const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../database/db');
const ArtifactStorage = require('../utils/artifact-storage');

const artifactStorage = new ArtifactStorage();

/**
 * POST /api/runs
 * Create a new pipeline run
 */
router.post('/', async (req, res) => {
    try {
        const { run_id, pipeline_name, product_id, metadata } = req.body;

        if (!pipeline_name) {
            return res.status(400).json({ error: 'pipeline_name is required' });
        }

        const run = await db.insertOne('runs', {
            run_id: run_id || uuidv4(),
            pipeline_name,
            product_id,
            metadata: metadata ? JSON.stringify(metadata) : null,
            status: 'running'
        });

        res.status(201).json(run);
    } catch (error) {
        console.error('Error creating run:', error);
        res.status(500).json({ error: 'Failed to create run' });
    }
});

/**
 * GET /api/runs
 * List runs with filtering
 */
router.get('/', async (req, res) => {
    try {
        const {
            has_anomaly,
            status,
            pipeline_name,
            limit = 100,
            offset = 0,
            order_by = 'started_at DESC'
        } = req.query;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (has_anomaly !== undefined) {
            whereConditions.push(`has_anomaly = $${paramIndex++}`);
            params.push(has_anomaly === 'true');
        }

        if (status) {
            whereConditions.push(`status = $${paramIndex++}`);
            params.push(status);
        }

        if (pipeline_name) {
            whereConditions.push(`pipeline_name = $${paramIndex++}`);
            params.push(pipeline_name);
        }

        const whereClause = whereConditions.length > 0
            ? `WHERE ${whereConditions.join(' AND ')}`
            : '';

        const query = `
      SELECT r.*, 
             COUNT(DISTINCT s.id) as step_count,
             COUNT(DISTINCT af.id) as anomaly_count
      FROM runs r
      LEFT JOIN steps s ON r.id = s.run_id
      LEFT JOIN anomaly_flags af ON r.id = af.run_id
      ${whereClause}
      GROUP BY r.id
      ORDER BY ${order_by}
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;

        params.push(parseInt(limit), parseInt(offset));

        const result = await db.query(query, params);

        res.json({
            runs: result.rows,
            count: result.rows.length,
            limit: parseInt(limit),
            offset: parseInt(offset)
        });
    } catch (error) {
        console.error('Error listing runs:', error);
        res.status(500).json({ error: 'Failed to list runs' });
    }
});

/**
 * GET /api/runs/:id
 * Get run details with all steps
 */
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // Get run
        const runResult = await db.query('SELECT * FROM runs WHERE run_id = $1 OR id = $1::uuid', [id]);
        if (runResult.rows.length === 0) {
            return res.status(404).json({ error: 'Run not found' });
        }
        const run = runResult.rows[0];

        // Get steps with signals
        const stepsResult = await db.query(`
      SELECT s.*, 
             json_agg(DISTINCT ss.*) FILTER (WHERE ss.id IS NOT NULL) as signals,
             json_agg(DISTINCT a.*) FILTER (WHERE a.id IS NOT NULL) as artifacts
      FROM steps s
      LEFT JOIN step_signals ss ON s.id = ss.step_id
      LEFT JOIN s3_artifacts a ON s.id = a.step_id
      WHERE s.run_id = $1
      GROUP BY s.id
      ORDER BY s.started_at
    `, [run.id]);

        // Get anomaly flags
        const anomaliesResult = await db.query(`
      SELECT * FROM anomaly_flags
      WHERE run_id = $1
      ORDER BY created_at DESC
    `, [run.id]);

        res.json({
            run,
            steps: stepsResult.rows,
            anomalies: anomaliesResult.rows
        });
    } catch (error) {
        console.error('Error getting run:', error);
        res.status(500).json({ error: 'Failed to get run' });
    }
});

/**
 * POST /api/runs/:id/steps
 * Record a step execution
 */
router.post('/:id/steps', async (req, res) => {
    try {
        const { id } = req.params;
        const { step, signals, anomaly, artifacts } = req.body;

        // Verify run exists
        const runResult = await db.query('SELECT * FROM runs WHERE run_id = $1 OR id = $1::uuid', [id]);
        if (runResult.rows.length === 0) {
            return res.status(404).json({ error: 'Run not found' });
        }
        const run = runResult.rows[0];

        // Use transaction for consistency
        const result = await db.transaction(async (client) => {
            // Insert step
            const stepResult = await client.query(`
        INSERT INTO steps (
          run_id, step_name, step_type, input_count, output_count,
          duration_ms, confidence_score, started_at, completed_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *
      `, [
                run.id, step.step_name, step.step_type, step.input_count, step.output_count,
                step.duration_ms, step.confidence_score, step.started_at, step.completed_at
            ]);
            const insertedStep = stepResult.rows[0];

            // Insert signals
            for (const signal of signals || []) {
                await client.query(`
          INSERT INTO step_signals (
            step_id, signal_type, signal_data, agreement_score,
            semantic_similarity, anomaly_detected
          ) VALUES ($1, $2, $3, $4, $5, $6)
        `, [
                    insertedStep.id, signal.signal_type, JSON.stringify(signal.signal_data),
                    signal.agreement_score, signal.semantic_similarity, signal.anomaly_detected
                ]);
            }

            // Store artifacts
            if (artifacts) {
                await artifactStorage.initialize();

                if (artifacts.store_aggregated_stats) {
                    const metadata = await artifactStorage.storeAggregatedStats(artifacts.data.aggregated_stats);
                    await client.query(`
            INSERT INTO s3_artifacts (step_id, artifact_type, storage_key, file_size_bytes, ttl_expires_at)
            VALUES ($1, $2, $3, $4, $5)
          `, [insertedStep.id, metadata.artifact_type, metadata.storage_key,
                    metadata.file_size_bytes, metadata.ttl_expires_at]);
                }

                if (artifacts.store_top_k && artifacts.data.top_k) {
                    const metadata = await artifactStorage.storeTopKCandidates(
                        artifacts.data.top_k,
                        artifacts.data.top_k.candidates
                    );
                    await client.query(`
            INSERT INTO s3_artifacts (step_id, artifact_type, storage_key, file_size_bytes, ttl_expires_at)
            VALUES ($1, $2, $3, $4, $5)
          `, [insertedStep.id, metadata.artifact_type, metadata.storage_key,
                    metadata.file_size_bytes, metadata.ttl_expires_at]);
                }

                if (artifacts.store_rejection_samples && artifacts.data.rejection_samples) {
                    const metadata = await artifactStorage.storeRejectionSamples(
                        artifacts.data.rejection_samples,
                        artifacts.data.rejection_samples.rejection_samples
                    );
                    await client.query(`
            INSERT INTO s3_artifacts (step_id, artifact_type, storage_key, file_size_bytes, ttl_expires_at)
            VALUES ($1, $2, $3, $4, $5)
          `, [insertedStep.id, metadata.artifact_type, metadata.storage_key,
                    metadata.file_size_bytes, metadata.ttl_expires_at]);
                }

                if (artifacts.store_full_snapshot && artifacts.data.full_snapshot) {
                    const metadata = await artifactStorage.storeFullSnapshot(
                        artifacts.data.full_snapshot,
                        artifacts.data.full_snapshot.full_data
                    );
                    await client.query(`
            INSERT INTO s3_artifacts (step_id, artifact_type, storage_key, file_size_bytes, ttl_expires_at)
            VALUES ($1, $2, $3, $4, $5)
          `, [insertedStep.id, metadata.artifact_type, metadata.storage_key,
                    metadata.file_size_bytes, metadata.ttl_expires_at]);
                }
            }

            // Create anomaly flags if detected
            if (anomaly && anomaly.has_anomaly) {
                await client.query(`
          INSERT INTO anomaly_flags (run_id, step_id, flag_type, severity, description)
          VALUES ($1, $2, $3, $4, $5)
        `, [
                    run.id, insertedStep.id,
                    anomaly.anomaly_types.join(','),
                    anomaly.severity,
                    `Anomaly score: ${anomaly.anomaly_score.toFixed(2)}`
                ]);

                // Update run anomaly status
                await client.query(`
          UPDATE runs
          SET has_anomaly = TRUE,
              anomaly_score = GREATEST(COALESCE(anomaly_score, 0), $1)
          WHERE id = $2
        `, [anomaly.anomaly_score, run.id]);
            }

            return insertedStep;
        });

        res.status(201).json(result);
    } catch (error) {
        console.error('Error recording step:', error);
        res.status(500).json({ error: 'Failed to record step' });
    }
});

/**
 * PATCH /api/runs/:id
 * Update run status (e.g., mark as completed)
 */
router.patch('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { status, total_duration_ms } = req.body;

        const updates = {};
        if (status) updates.status = status;
        if (total_duration_ms) updates.total_duration_ms = total_duration_ms;
        if (status === 'completed') updates.completed_at = new Date().toISOString();

        const result = await db.updateById('runs', id, updates);

        if (!result) {
            return res.status(404).json({ error: 'Run not found' });
        }

        res.json(result);
    } catch (error) {
        console.error('Error updating run:', error);
        res.status(500).json({ error: 'Failed to update run' });
    }
});

module.exports = router;
