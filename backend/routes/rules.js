const express = require('express');
const router = express.Router();
const db = require('../database/db');

/**
 * GET /api/rules
 * List all rules (overrides, guards, biases)
 */
router.get('/', async (req, res) => {
    try {
        const {
            rule_type,
            enabled,
            limit = 100,
            offset = 0
        } = req.query;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (rule_type) {
            whereConditions.push(`rule_type = $${paramIndex++}`);
            params.push(rule_type);
        }

        if (enabled !== undefined) {
            whereConditions.push(`enabled = $${paramIndex++}`);
            params.push(enabled === 'true');
        }

        const whereClause = whereConditions.length > 0
            ? `WHERE ${whereConditions.join(' AND ')}`
            : '';

        const query = `
      SELECT ro.*,
             fp.failure_type,
             fp.frequency as pattern_frequency
      FROM rule_overrides ro
      LEFT JOIN failure_patterns fp ON ro.source_pattern_id = fp.id
      ${whereClause}
      ORDER BY ro.created_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;

        params.push(parseInt(limit), parseInt(offset));

        const result = await db.query(query, params);

        res.json({
            rules: result.rows,
            count: result.rows.length,
            limit: parseInt(limit),
            offset: parseInt(offset)
        });
    } catch (error) {
        console.error('Error listing rules:', error);
        res.status(500).json({ error: 'Failed to list rules' });
    }
});

/**
 * POST /api/rules
 * Create a new rule
 */
router.post('/', async (req, res) => {
    try {
        const { rule_type, rule_name, rule_config, source_pattern_id, created_by } = req.body;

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

        const rule = await db.insertOne('rule_overrides', {
            rule_type,
            rule_name,
            rule_config: JSON.stringify(rule_config),
            source_pattern_id,
            created_by,
            enabled: true,
            version: 1
        });

        res.status(201).json(rule);
    } catch (error) {
        console.error('Error creating rule:', error);
        res.status(500).json({ error: 'Failed to create rule' });
    }
});

/**
 * GET /api/rules/:id
 * Get rule details
 */
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const result = await db.query(`
      SELECT ro.*,
             fp.failure_type,
             fp.frequency,
             fp.signal_signature
      FROM rule_overrides ro
      LEFT JOIN failure_patterns fp ON ro.source_pattern_id = fp.id
      WHERE ro.id = $1
    `, [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Rule not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error getting rule:', error);
        res.status(500).json({ error: 'Failed to get rule' });
    }
});

/**
 * PUT /api/rules/:id
 * Update a rule
 */
router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { rule_name, rule_config, enabled } = req.body;

        // Get current rule
        const currentResult = await db.query('SELECT * FROM rule_overrides WHERE id = $1', [id]);
        if (currentResult.rows.length === 0) {
            return res.status(404).json({ error: 'Rule not found' });
        }
        const currentRule = currentResult.rows[0];

        const updates = {};
        if (rule_name) updates.rule_name = rule_name;
        if (rule_config) {
            updates.rule_config = JSON.stringify(rule_config);
            updates.version = currentRule.version + 1;
        }
        if (enabled !== undefined) updates.enabled = enabled;

        const result = await db.updateById('rule_overrides', id, updates);

        res.json(result);
    } catch (error) {
        console.error('Error updating rule:', error);
        res.status(500).json({ error: 'Failed to update rule' });
    }
});

/**
 * DELETE /api/rules/:id
 * Delete a rule
 */
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const result = await db.query('DELETE FROM rule_overrides WHERE id = $1 RETURNING *', [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Rule not found' });
        }

        res.json({ message: 'Rule deleted successfully', rule: result.rows[0] });
    } catch (error) {
        console.error('Error deleting rule:', error);
        res.status(500).json({ error: 'Failed to delete rule' });
    }
});

/**
 * GET /api/rules/stats/effectiveness
 * Get rule effectiveness metrics
 */
router.get('/stats/effectiveness', async (req, res) => {
    try {
        // This would require tracking rule application and outcomes
        // For now, return basic stats
        const query = `
      SELECT 
        rule_type,
        COUNT(*) as total_rules,
        COUNT(*) FILTER (WHERE enabled = TRUE) as enabled_rules,
        COUNT(*) FILTER (WHERE source_pattern_id IS NOT NULL) as promoted_from_patterns
      FROM rule_overrides
      GROUP BY rule_type
      ORDER BY rule_type
    `;

        const result = await db.query(query);

        res.json({
            effectiveness: result.rows
        });
    } catch (error) {
        console.error('Error getting rule effectiveness:', error);
        res.status(500).json({ error: 'Failed to get rule effectiveness' });
    }
});

module.exports = router;
