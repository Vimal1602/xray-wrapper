const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

/**
 * Artifact Storage Manager
 * Handles forensic artifact storage with smart data reduction
 * Supports local file system and S3 storage
 */
class ArtifactStorage {
    constructor() {
        this.storageType = process.env.STORAGE_TYPE || 'local';
        this.artifactsDir = process.env.ARTIFACTS_DIR || './artifacts';
        this.artifactTtlDays = parseInt(process.env.ARTIFACT_TTL_DAYS || '30');
        this.fullSnapshotTtlDays = parseInt(process.env.FULL_SNAPSHOT_TTL_DAYS || '7');

        // Initialize S3 if configured
        if (this.storageType === 's3') {
            const AWS = require('aws-sdk');
            this.s3 = new AWS.S3({
                region: process.env.AWS_REGION,
                accessKeyId: process.env.AWS_ACCESS_KEY_ID,
                secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
            });
            this.s3Bucket = process.env.S3_BUCKET;
        }
    }

    /**
     * Initialize local storage directory
     */
    async initialize() {
        if (this.storageType === 'local') {
            await fs.mkdir(this.artifactsDir, { recursive: true });
            console.log(`Artifact storage initialized: ${this.artifactsDir}`);
        }
    }

    /**
     * Store aggregated statistics (DEFAULT mode)
     * @param {Object} stepData - Step execution data
     * @returns {Object} Storage metadata
     */
    async storeAggregatedStats(stepData) {
        const stats = {
            counts: {
                input: stepData.input_count,
                output: stepData.output_count,
                dropped: stepData.input_count - stepData.output_count
            },
            drop_rate: stepData.drop_rate,
            duration_ms: stepData.duration_ms,
            timestamp: new Date().toISOString()
        };

        // Add rejection breakdown if available
        if (stepData.rejection_breakdown) {
            stats.rejection_reasons = stepData.rejection_breakdown;
        }

        // Add score histogram if available
        if (stepData.score_histogram) {
            stats.score_histogram = stepData.score_histogram;
        }

        const storageKey = this._generateStorageKey(stepData.step_id, 'aggregated_stats');
        const metadata = await this._store(storageKey, stats, this.artifactTtlDays);

        return {
            artifact_type: 'aggregated_stats',
            storage_key: storageKey,
            ...metadata
        };
    }

    /**
     * Store top-K candidates (K ≤ 50)
     * @param {Object} stepData - Step execution data
     * @param {Array} candidates - Top candidates
     * @param {number} k - Number of top candidates (max 50)
     * @returns {Object} Storage metadata
     */
    async storeTopKCandidates(stepData, candidates, k = 50) {
        if (k > 50) {
            console.warn(`Top-K limited to 50, received ${k}`);
            k = 50;
        }

        const topK = {
            k: Math.min(k, candidates.length),
            total_candidates: candidates.length,
            top_candidates: candidates.slice(0, k).map(c => ({
                id: c.id,
                score: c.score,
                title: c.title,
                category: c.category,
                rank: c.rank
            })),
            timestamp: new Date().toISOString()
        };

        const storageKey = this._generateStorageKey(stepData.step_id, 'top_k');
        const metadata = await this._store(storageKey, topK, this.artifactTtlDays);

        return {
            artifact_type: 'top_k',
            storage_key: storageKey,
            ...metadata
        };
    }

    /**
     * Store rejection samples (HIGHLY VALUABLE)
     * @param {Object} stepData - Step execution data
     * @param {Object} rejectionSamples - Categorized rejection samples
     * @returns {Object} Storage metadata
     */
    async storeRejectionSamples(stepData, rejectionSamples) {
        const samples = {
            total_rejected: stepData.input_count - stepData.output_count,
            samples_by_reason: {},
            timestamp: new Date().toISOString()
        };

        // Store up to 10 samples per rejection reason
        for (const [reason, items] of Object.entries(rejectionSamples)) {
            samples.samples_by_reason[reason] = items.slice(0, 10).map(item => ({
                id: item.id,
                title: item.title,
                category: item.category,
                rejection_details: item.rejection_details
            }));
        }

        const storageKey = this._generateStorageKey(stepData.step_id, 'rejection_samples');
        const metadata = await this._store(storageKey, samples, this.artifactTtlDays);

        return {
            artifact_type: 'rejection_samples',
            storage_key: storageKey,
            ...metadata
        };
    }

    /**
     * Store full snapshot (RARE, CONDITIONAL)
     * Only triggered when: drop_rate > 95%, confidence < threshold, or known failure pattern
     * @param {Object} stepData - Step execution data
     * @param {Object} fullData - Complete step data
     * @returns {Object} Storage metadata
     */
    async storeFullSnapshot(stepData, fullData) {
        console.warn(`Full snapshot triggered for step ${stepData.step_id} - This is rare!`);

        const snapshot = {
            step_data: stepData,
            full_data: fullData,
            trigger_reason: this._getSnapshotTriggerReason(stepData),
            timestamp: new Date().toISOString(),
            warning: 'This is a full snapshot with TTL auto-deletion'
        };

        const storageKey = this._generateStorageKey(stepData.step_id, 'full_snapshot');
        const metadata = await this._store(storageKey, snapshot, this.fullSnapshotTtlDays);

        return {
            artifact_type: 'full_snapshot',
            storage_key: storageKey,
            ...metadata
        };
    }

    /**
     * Determine if full snapshot should be triggered
     * @param {Object} stepData - Step execution data
     * @returns {boolean} Should trigger full snapshot
     */
    shouldTriggerFullSnapshot(stepData) {
        const dropRateThreshold = parseFloat(process.env.DROP_RATE_THRESHOLD || '0.95');
        const confidenceThreshold = parseFloat(process.env.SIMILARITY_THRESHOLD || '0.55');

        return (
            stepData.drop_rate > dropRateThreshold ||
            (stepData.confidence_score && stepData.confidence_score < confidenceThreshold) ||
            stepData.known_failure_pattern_matched
        );
    }

    /**
     * Get reason for snapshot trigger
     * @param {Object} stepData - Step execution data
     * @returns {string} Trigger reason
     */
    _getSnapshotTriggerReason(stepData) {
        const reasons = [];

        if (stepData.drop_rate > 0.95) {
            reasons.push(`drop_rate=${stepData.drop_rate.toFixed(4)}`);
        }
        if (stepData.confidence_score && stepData.confidence_score < 0.55) {
            reasons.push(`low_confidence=${stepData.confidence_score.toFixed(2)}`);
        }
        if (stepData.known_failure_pattern_matched) {
            reasons.push('known_failure_pattern');
        }

        return reasons.join(', ');
    }

    /**
     * Generate storage key for artifact
     * @param {string} stepId - Step ID
     * @param {string} artifactType - Artifact type
     * @returns {string} Storage key
     */
    _generateStorageKey(stepId, artifactType) {
        const timestamp = Date.now();
        const hash = crypto.createHash('md5').update(`${stepId}-${timestamp}`).digest('hex').substring(0, 8);
        return `${artifactType}/${stepId}_${hash}.json`;
    }

    /**
     * Store artifact to local file system or S3
     * @param {string} key - Storage key
     * @param {Object} data - Data to store
     * @param {number} ttlDays - TTL in days
     * @returns {Object} Storage metadata
     */
    async _store(key, data, ttlDays) {
        const jsonData = JSON.stringify(data, null, 2);
        const fileSize = Buffer.byteLength(jsonData, 'utf8');
        const ttlExpiresAt = new Date();
        ttlExpiresAt.setDate(ttlExpiresAt.getDate() + ttlDays);

        if (this.storageType === 'local') {
            const filePath = path.join(this.artifactsDir, key);
            await fs.mkdir(path.dirname(filePath), { recursive: true });
            await fs.writeFile(filePath, jsonData);

            return {
                file_size_bytes: fileSize,
                ttl_expires_at: ttlExpiresAt.toISOString(),
                storage_path: filePath
            };
        } else if (this.storageType === 's3') {
            await this.s3.putObject({
                Bucket: this.s3Bucket,
                Key: key,
                Body: jsonData,
                ContentType: 'application/json',
                Metadata: {
                    ttl_expires_at: ttlExpiresAt.toISOString()
                }
            }).promise();

            return {
                file_size_bytes: fileSize,
                ttl_expires_at: ttlExpiresAt.toISOString(),
                s3_uri: `s3://${this.s3Bucket}/${key}`
            };
        }
    }

    /**
     * Retrieve artifact from storage
     * @param {string} key - Storage key
     * @returns {Object} Artifact data
     */
    async retrieve(key) {
        if (this.storageType === 'local') {
            const filePath = path.join(this.artifactsDir, key);
            const data = await fs.readFile(filePath, 'utf8');
            return JSON.parse(data);
        } else if (this.storageType === 's3') {
            const result = await this.s3.getObject({
                Bucket: this.s3Bucket,
                Key: key
            }).promise();
            return JSON.parse(result.Body.toString());
        }
    }

    /**
     * Delete expired artifacts
     * @returns {number} Number of deleted artifacts
     */
    async cleanupExpired() {
        // This would be called by a cron job
        // For local storage, scan directory and delete expired files
        // For S3, use lifecycle policies
        console.log('Cleanup expired artifacts...');
        // Implementation depends on storage type
        return 0;
    }
}

module.exports = ArtifactStorage;
