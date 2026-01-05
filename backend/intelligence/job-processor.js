const FailureAnalyzer = require('./analyzer');
const RuleGenerator = require('./rule-generator');
require('dotenv').config();

/**
 * Background Job Processor
 * Runs async analysis jobs to detect patterns and promote rules
 */
class JobProcessor {
    constructor() {
        this.analyzer = new FailureAnalyzer();
        this.ruleGenerator = new RuleGenerator();
        this.interval = parseInt(process.env.ANALYSIS_INTERVAL_MS || '60000'); // 1 minute
        this.batchSize = parseInt(process.env.ANALYSIS_BATCH_SIZE || '100');
        this.running = false;
        this.timer = null;
    }

    /**
     * Start the job processor
     */
    start() {
        if (this.running) {
            console.log('Job processor already running');
            return;
        }

        console.log(`Starting intelligence engine job processor (interval: ${this.interval}ms, batch: ${this.batchSize})`);
        this.running = true;

        // Run immediately
        this._runJobs();

        // Schedule periodic runs
        this.timer = setInterval(() => {
            this._runJobs();
        }, this.interval);
    }

    /**
     * Stop the job processor
     */
    stop() {
        if (!this.running) {
            console.log('Job processor not running');
            return;
        }

        console.log('Stopping intelligence engine job processor');
        this.running = false;

        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    /**
     * Run all analysis jobs
     */
    async _runJobs() {
        if (!this.running) return;

        const startTime = Date.now();
        console.log('\n=== Intelligence Engine Job Run ===');
        console.log(`Started at: ${new Date().toISOString()}`);

        try {
            // Job 1: Analyze anomalous runs
            console.log('\n[Job 1] Analyzing anomalous runs...');
            const analysisResult = await this.analyzer.analyzeRuns(this.batchSize);
            console.log(`✓ Analyzed ${analysisResult.analyzed} runs, detected ${analysisResult.patterns_detected} patterns`);

            // Job 2: Auto-promote high-confidence patterns to rules
            console.log('\n[Job 2] Auto-promoting patterns to rules...');
            const promotedRules = await this.ruleGenerator.autoPromotePatterns();
            console.log(`✓ Promoted ${promotedRules.length} patterns to rules`);

            // Job 3: Cleanup expired artifacts (if needed)
            // This could be implemented as a separate cleanup job

            const duration = Date.now() - startTime;
            console.log(`\n=== Job Run Complete (${duration}ms) ===\n`);
        } catch (error) {
            console.error('Error running intelligence jobs:', error);
        }
    }

    /**
     * Run jobs manually (for testing)
     */
    async runOnce() {
        await this._runJobs();
    }
}

// If run directly, start the processor
if (require.main === module) {
    const processor = new JobProcessor();
    processor.start();

    // Graceful shutdown
    process.on('SIGTERM', () => {
        console.log('SIGTERM received, shutting down...');
        processor.stop();
        process.exit(0);
    });

    process.on('SIGINT', () => {
        console.log('SIGINT received, shutting down...');
        processor.stop();
        process.exit(0);
    });
}

module.exports = JobProcessor;
