const express = require('express');
const router = express.Router();
const db = require('../database/db');

/**
 * GET /api/failures
 * List failure patterns with frequency
 */
router.get('/', async (req, res) => {
    try {
        const {
            failure_type,
            step_type,
            min_frequency,
            promoted_to_rule,
            limit = 100,
            offset = 0
        } = req.query;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (failure_type) {
            whereConditions.push(`failure_type = $${paramIndex++}`);
            params.push(failure_type);
        }

        if (step_type) {
            whereConditions.push(`step_type = $${paramIndex++}`);
            params.push(step_type);
        }

        if (min_frequency) {
            whereConditions.push(`frequency >= $${paramIndex++}`);
            params.push(parseInt(min_frequency));
        }

        if (promoted_to_rule !== undefined) {
            whereConditions.push(`promoted_to_rule = $${paramIndex++}`);
            params.push(promoted_to_rule === 'true');
        }

        const whereClause = whereConditions.length > 0
            ? `WHERE ${whereConditions.join(' AND ')}`
            : '';

        const query = `
      SELECT fp.*,
             COUNT(DISTINCT ro.id) as rule_count,
             EXTRACT(EPOCH FROM (fp.last_seen_at - fp.first_seen_at)) / 3600 as hours_active
      FROM failure_patterns fp
      LEFT JOIN rule_overrides ro ON fp.id = ro.source_pattern_id
      ${whereClause}
      GROUP BY fp.id
      ORDER BY fp.frequency DESC, fp.confidence DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;

        params.push(parseInt(limit), parseInt(offset));

        const result = await db.query(query, params);

        res.json({
            patterns: result.rows,
            count: result.rows.length,
            limit: parseInt(limit),
            offset: parseInt(offset)
        });
    } catch (error) {
        console.error('Error listing failure patterns:', error);
        res.status(500).json({ error: 'Failed to list failure patterns' });
    }
});

/**
 * GET /api/failures/:id
 * Get failure pattern details
 */
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const result = await db.query('SELECT * FROM failure_patterns WHERE id = $1', [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Failure pattern not found' });
        }

        const pattern = result.rows[0];

        // Get related rules
        const rulesResult = await db.query(`
      SELECT * FROM rule_overrides
      WHERE source_pattern_id = $1
      ORDER BY created_at DESC
    `, [id]);

        // Get recent affected runs (sample)
        const affectedRunsResult = await db.query(`
      SELECT DISTINCT r.run_id, r.pipeline_name, r.started_at, s.step_name
      FROM runs r
      JOIN steps s ON r.id = s.run_id
      JOIN step_signals ss ON s.id = ss.step_id
      WHERE s.step_type = $1
      AND ss.anomaly_detected = TRUE
      ORDER BY r.started_at DESC
      LIMIT 10
    `, [pattern.step_type]);

        res.json({
            pattern,
            rules: rulesResult.rows,
            affected_runs_sample: affectedRunsResult.rows
        });
    } catch (error) {
        console.error('Error getting failure pattern:', error);
        res.status(500).json({ error: 'Failed to get failure pattern' });
    }
});

/**
 * POST /api/failures/:id/promote
 * Promote failure pattern to rule
 */
router.post('/:id/promote', async (req, res) => {
    try {
        const { id } = req.params;
        const { rule_type, rule_name, rule_config, created_by } = req.body;

        if (!rule_type || !rule_name || !rule_config) {
            return res.status(400).json({
                error: 'rule_type, rule_name, and rule_config are required'
            });
        }

        const validRuleTypes = ['prompt_guard', 'retrieval_bias', 'deterministic_override'];
        if (!validRuleTypes.includes(rule_type)) {
            return res.status(400).json({
                error: `Invalid rule_type. Must be one of: ${validRuleTypes.join(', ')}`
            });
        }

        // Verify pattern exists
        const patternResult = await db.query('SELECT * FROM failure_patterns WHERE id = $1', [id]);
        if (patternResult.rows.length === 0) {
            return res.status(404).json({ error: 'Failure pattern not found' });
        }

        const result = await db.transaction(async (client) => {
            // Create rule
            const ruleResult = await client.query(`
        INSERT INTO rule_overrides (
          rule_type, rule_name, rule_config, source_pattern_id, created_by
        ) VALUES ($1, $2, $3, $4, $5)
        RETURNING *
      `, [rule_type, rule_name, JSON.stringify(rule_config), id, created_by]);

            // Mark pattern as promoted
            await client.query(`
        UPDATE failure_patterns
        SET promoted_to_rule = TRUE
        WHERE id = $1
      `, [id]);

            return ruleResult.rows[0];
        });

        res.status(201).json(result);
    } catch (error) {
        console.error('Error promoting pattern to rule:', error);
        res.status(500).json({ error: 'Failed to promote pattern to rule' });
    }
});

/**
 * GET /api/failures/stats/trending
 * Get trending failure patterns
 */
router.get('/stats/trending', async (req, res) => {
    try {
        const { time_range = '7d', limit = 10 } = req.query;

        const timeThresholds = {
            '1d': '1 day',
            '7d': '7 days',
            '30d': '30 days'
        };
        const timeThreshold = timeThresholds[time_range] || '7 days';

        const query = `
      SELECT 
        fp.*,
        COUNT(DISTINCT ro.id) as rule_count,
        EXTRACT(EPOCH FROM (fp.last_seen_at - fp.first_seen_at)) / 3600 as hours_active,
        fp.frequency::FLOAT / NULLIF(EXTRACT(EPOCH FROM (fp.last_seen_at - fp.first_seen_at)) / 3600, 0) as frequency_per_hour
      FROM failure_patterns fp
      LEFT JOIN rule_overrides ro ON fp.id = ro.source_pattern_id
      WHERE fp.last_seen_at > NOW() - INTERVAL '${timeThreshold}'
      GROUP BY fp.id
      ORDER BY frequency_per_hour DESC NULLS LAST, fp.frequency DESC
      LIMIT $1
    `;

        const result = await db.query(query, [parseInt(limit)]);

        res.json({
            time_range,
            trending_patterns: result.rows
        });
    } catch (error) {
        console.error('Error getting trending patterns:', error);
        res.status(500).json({ error: 'Failed to get trending patterns' });
    }
});

module.exports = router;
