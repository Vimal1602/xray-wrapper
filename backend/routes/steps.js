const express = require('express');
const router = express.Router();
const db = require('../database/db');

/**
 * GET /api/steps
 * Query steps with filters
 */
router.get('/', async (req, res) => {
    try {
        const {
            step_type,
            drop_rate_gt,
            drop_rate_lt,
            similarity_lt,
            agreement_lt,
            has_anomaly,
            limit = 100,
            offset = 0
        } = req.query;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (step_type) {
            whereConditions.push(`s.step_type = $${paramIndex++}`);
            params.push(step_type);
        }

        if (drop_rate_gt) {
            whereConditions.push(`s.drop_rate > $${paramIndex++}`);
            params.push(parseFloat(drop_rate_gt));
        }

        if (drop_rate_lt) {
            whereConditions.push(`s.drop_rate < $${paramIndex++}`);
            params.push(parseFloat(drop_rate_lt));
        }

        if (similarity_lt) {
            whereConditions.push(`EXISTS (
        SELECT 1 FROM step_signals ss 
        WHERE ss.step_id = s.id 
        AND ss.signal_type = 'similarity' 
        AND ss.semantic_similarity < $${paramIndex++}
      )`);
            params.push(parseFloat(similarity_lt));
        }

        if (agreement_lt) {
            whereConditions.push(`EXISTS (
        SELECT 1 FROM step_signals ss 
        WHERE ss.step_id = s.id 
        AND ss.signal_type = 'disagreement' 
        AND ss.agreement_score < $${paramIndex++}
      )`);
            params.push(parseFloat(agreement_lt));
        }

        if (has_anomaly !== undefined) {
            whereConditions.push(`EXISTS (
        SELECT 1 FROM step_signals ss 
        WHERE ss.step_id = s.id 
        AND ss.anomaly_detected = $${paramIndex++}
      )`);
            params.push(has_anomaly === 'true');
        }

        const whereClause = whereConditions.length > 0
            ? `WHERE ${whereConditions.join(' AND ')}`
            : '';

        const query = `
      SELECT s.*,
             r.run_id,
             r.pipeline_name,
             json_agg(DISTINCT ss.*) FILTER (WHERE ss.id IS NOT NULL) as signals
      FROM steps s
      JOIN runs r ON s.run_id = r.id
      LEFT JOIN step_signals ss ON s.id = ss.step_id
      ${whereClause}
      GROUP BY s.id, r.run_id, r.pipeline_name
      ORDER BY s.started_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;

        params.push(parseInt(limit), parseInt(offset));

        const result = await db.query(query, params);

        res.json({
            steps: result.rows,
            count: result.rows.length,
            limit: parseInt(limit),
            offset: parseInt(offset)
        });
    } catch (error) {
        console.error('Error querying steps:', error);
        res.status(500).json({ error: 'Failed to query steps' });
    }
});

/**
 * GET /api/steps/:id
 * Get step details with signals and artifacts
 */
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // Get step
        const stepResult = await db.query(`
      SELECT s.*, r.run_id, r.pipeline_name
      FROM steps s
      JOIN runs r ON s.run_id = r.id
      WHERE s.id = $1
    `, [id]);

        if (stepResult.rows.length === 0) {
            return res.status(404).json({ error: 'Step not found' });
        }
        const step = stepResult.rows[0];

        // Get signals
        const signalsResult = await db.query(`
      SELECT * FROM step_signals
      WHERE step_id = $1
      ORDER BY created_at
    `, [id]);

        // Get artifacts
        const artifactsResult = await db.query(`
      SELECT * FROM s3_artifacts
      WHERE step_id = $1
      ORDER BY created_at
    `, [id]);

        res.json({
            step,
            signals: signalsResult.rows,
            artifacts: artifactsResult.rows
        });
    } catch (error) {
        console.error('Error getting step:', error);
        res.status(500).json({ error: 'Failed to get step' });
    }
});

/**
 * GET /api/steps/stats/summary
 * Get aggregated statistics across steps
 */
router.get('/stats/summary', async (req, res) => {
    try {
        const { step_type, time_range = '24h' } = req.query;

        // Calculate time threshold
        const timeThresholds = {
            '1h': '1 hour',
            '24h': '24 hours',
            '7d': '7 days',
            '30d': '30 days'
        };
        const timeThreshold = timeThresholds[time_range] || '24 hours';

        let stepTypeCondition = '';
        const params = [];
        if (step_type) {
            stepTypeCondition = 'AND s.step_type = $1';
            params.push(step_type);
        }

        const query = `
      SELECT 
        s.step_type,
        COUNT(*) as total_steps,
        AVG(s.drop_rate) as avg_drop_rate,
        MAX(s.drop_rate) as max_drop_rate,
        AVG(s.duration_ms) as avg_duration_ms,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM step_signals ss 
          WHERE ss.step_id = s.id AND ss.anomaly_detected = TRUE
        )) as anomaly_count
      FROM steps s
      WHERE s.started_at > NOW() - INTERVAL '${timeThreshold}'
      ${stepTypeCondition}
      GROUP BY s.step_type
      ORDER BY s.step_type
    `;

        const result = await db.query(query, params);

        res.json({
            time_range,
            summary: result.rows
        });
    } catch (error) {
        console.error('Error getting step stats:', error);
        res.status(500).json({ error: 'Failed to get step stats' });
    }
});

module.exports = router;
