const XRayClient = require('../backend/xray-sdk');

/**
 * Mock Competitor Matching Pipeline
 * Demonstrates SDK integration and generates test data
 */
class MockCompetitorPipeline {
    constructor() {
        this.xray = new XRayClient({
            apiUrl: 'http://localhost:4000/api',
            enabled: true
        });
    }

    /**
     * Run a complete pipeline execution
     * @param {Object} product - Input product
     * @returns {Object} Selected competitor
     */
    async run(product) {
        console.log(`\n=== Running Pipeline for Product: ${product.title} ===`);

        // Start run
        const runId = await this.xray.startRun({
            pipeline_name: 'competitor_matching_v1',
            product_id: product.id,
            metadata: { source: 'mock_pipeline' }
        });

        const startTime = Date.now();

        try {
            // Step 1: Categorization
            const category = await this.stepCategorization(runId, product);

            // Step 2: Candidate Recall
            const candidates = await this.stepRecall(runId, product, category);

            // Step 3: Hard Filtering
            const filtered = await this.stepFilter(runId, candidates, product);

            // Step 4: Ranking
            const ranked = await this.stepRank(runId, filtered, product);

            // Step 5: Final Selection
            const selected = await this.stepSelect(runId, ranked);

            const totalDuration = Date.now() - startTime;
            console.log(`\n✓ Pipeline completed in ${totalDuration}ms`);
            console.log(`Selected competitor: ${selected?.title || 'None'}`);

            return selected;
        } catch (error) {
            console.error('Pipeline error:', error);
            throw error;
        } finally {
            // Flush SDK buffer
            await this.xray.close();
        }
    }

    /**
     * Step 1: Product Understanding / Categorization
     */
    async stepCategorization(runId, product) {
        console.log('\n[Step 1] Categorization...');
        const startTime = Date.now();

        // Simulate LLM categorization
        const llmOutput = this._simulateLLMCategorization(product);

        // Rule-based categorization
        const ruleOutput = this._ruleCategorization(product);

        // ML categorization
        const mlOutput = this._mlCategorization(product);

        const duration = Date.now() - startTime;

        // Record step with signals
        await this.xray.recordStep(runId, {
            step_name: 'categorization',
            step_type: 'categorization',
            input_count: 1,
            output_count: 1,
            duration_ms: duration,
            confidence_score: 0.85,
            outputs: {
                llm_output: llmOutput,
                rule_output: ruleOutput,
                ml_output: mlOutput
            },
            similarity_data: {
                input_text: product.title,
                output_text: llmOutput,
                input_embedding: this._mockEmbedding(product.title),
                output_embedding: this._mockEmbedding(llmOutput)
            }
        });

        console.log(`  LLM: ${llmOutput}, Rule: ${ruleOutput}, ML: ${mlOutput}`);

        // Use consensus (or LLM if no disagreement)
        return llmOutput === ruleOutput ? llmOutput : ruleOutput;
    }

    /**
     * Step 2: Candidate Recall
     */
    async stepRecall(runId, product, category) {
        console.log('\n[Step 2] Candidate Recall...');
        const startTime = Date.now();

        // Simulate vector search
        const candidates = this._generateMockCandidates(category, 5231);

        const duration = Date.now() - startTime;

        await this.xray.recordStep(runId, {
            step_name: 'vector_recall',
            step_type: 'recall',
            input_count: 1000000, // Catalog size
            output_count: candidates.length,
            duration_ms: duration,
            confidence_score: 0.92
        });

        console.log(`  Recalled ${candidates.length} candidates`);

        return candidates;
    }

    /**
     * Step 3: Hard Filtering
     */
    async stepFilter(runId, candidates, product) {
        console.log('\n[Step 3] Hard Filtering...');
        const startTime = Date.now();

        // Apply filters
        const filtered = [];
        const rejectionBreakdown = {
            category_mismatch: 0,
            price_outlier: 0,
            brand_mismatch: 0,
            out_of_stock: 0
        };

        const rejectionSamples = {
            category_mismatch: [],
            price_outlier: [],
            brand_mismatch: []
        };

        for (const candidate of candidates) {
            const rejection = this._shouldReject(candidate, product);

            if (rejection) {
                rejectionBreakdown[rejection]++;
                if (rejectionSamples[rejection] && rejectionSamples[rejection].length < 10) {
                    rejectionSamples[rejection].push({
                        id: candidate.id,
                        title: candidate.title,
                        category: candidate.category,
                        rejection_details: rejection
                    });
                }
            } else {
                filtered.push(candidate);
            }
        }

        const duration = Date.now() - startTime;

        await this.xray.recordStep(runId, {
            step_name: 'hard_filter',
            step_type: 'filter',
            input_count: candidates.length,
            output_count: filtered.length,
            duration_ms: duration,
            rejection_data: {
                input_count: candidates.length,
                output_count: filtered.length,
                rejection_breakdown: rejectionBreakdown
            },
            rejection_breakdown: rejectionBreakdown,
            rejection_samples: rejectionSamples
        });

        console.log(`  Filtered to ${filtered.length} candidates`);
        console.log(`  Rejections:`, rejectionBreakdown);

        return filtered;
    }

    /**
     * Step 4: Ranking / Scoring
     */
    async stepRank(runId, candidates, product) {
        console.log('\n[Step 4] Ranking...');
        const startTime = Date.now();

        // Score and rank candidates
        const ranked = candidates.map(c => ({
            ...c,
            score: this._calculateScore(c, product),
            rank: 0
        }));

        ranked.sort((a, b) => b.score - a.score);
        ranked.forEach((c, i) => c.rank = i + 1);

        const duration = Date.now() - startTime;

        await this.xray.recordStep(runId, {
            step_name: 'ml_ranking',
            step_type: 'rank',
            input_count: candidates.length,
            output_count: ranked.length,
            duration_ms: duration,
            confidence_score: 0.88,
            candidates: ranked.slice(0, 50), // Top 50 for storage
            score_histogram: this._generateScoreHistogram(ranked)
        });

        console.log(`  Ranked ${ranked.length} candidates`);

        return ranked;
    }

    /**
     * Step 5: Final Selection
     */
    async stepSelect(runId, ranked) {
        console.log('\n[Step 5] Final Selection...');
        const startTime = Date.now();

        // Select top candidate
        const selected = ranked.length > 0 ? ranked[0] : null;

        const duration = Date.now() - startTime;

        await this.xray.recordStep(runId, {
            step_name: 'final_selection',
            step_type: 'select',
            input_count: ranked.length,
            output_count: selected ? 1 : 0,
            duration_ms: duration,
            confidence_score: selected ? selected.score : 0
        });

        console.log(`  Selected: ${selected?.title || 'None'}`);

        return selected;
    }

    // === Simulation Helpers ===

    _simulateLLMCategorization(product) {
        // Intentionally introduce misclassification (50% chance for demo purposes)
        if (product.title.includes('iPhone') && Math.random() < 0.5) {
            return 'Laptop Accessories'; // Hallucination!
        }
        return this._correctCategory(product);
    }

    _ruleCategorization(product) {
        return this._correctCategory(product);
    }

    _mlCategorization(product) {
        return this._correctCategory(product);
    }

    _correctCategory(product) {
        if (product.title.includes('iPhone') || product.title.includes('Case')) {
            return 'Phone Cases';
        }
        if (product.title.includes('Laptop')) {
            return 'Laptop Accessories';
        }
        return 'Electronics';
    }

    _generateMockCandidates(category, count) {
        const candidates = [];
        for (let i = 0; i < count; i++) {
            candidates.push({
                id: `prod_${i}`,
                title: `${category} Product ${i}`,
                category: Math.random() < 0.9 ? category : 'Wrong Category',
                price: 10 + Math.random() * 90,
                brand: Math.random() < 0.8 ? 'BrandA' : 'BrandB',
                in_stock: Math.random() < 0.95
            });
        }
        return candidates;
    }

    _shouldReject(candidate, product) {
        if (candidate.category !== this._correctCategory(product)) {
            return 'category_mismatch';
        }
        if (Math.abs(candidate.price - 50) > 40) {
            return 'price_outlier';
        }
        if (!candidate.in_stock) {
            return 'out_of_stock';
        }
        return null;
    }

    _calculateScore(candidate, product) {
        return Math.random(); // Simplified scoring
    }

    _generateScoreHistogram(ranked) {
        const histogram = {
            '0-0.2': 0,
            '0.2-0.5': 0,
            '0.5-0.8': 0,
            '0.8-1.0': 0
        };

        for (const item of ranked) {
            if (item.score < 0.2) histogram['0-0.2']++;
            else if (item.score < 0.5) histogram['0.2-0.5']++;
            else if (item.score < 0.8) histogram['0.5-0.8']++;
            else histogram['0.8-1.0']++;
        }

        return histogram;
    }

    _mockEmbedding(text) {
        // Generate a simple mock embedding based on text
        const hash = text.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        return Array(128).fill(0).map((_, i) => Math.sin(hash + i) * 0.5 + 0.5);
    }
}

// Run example
async function main() {
    const pipeline = new MockCompetitorPipeline();

    const testProducts = [
        { id: 'p1', title: 'iPhone 14 Silicone Case - Black' },
        { id: 'p2', title: 'iPhone 13 Pro Leather Case - Blue' },
        { id: 'p3', title: 'Laptop Stand Aluminum' }
    ];

    for (const product of testProducts) {
        try {
            await pipeline.run(product);
            // Wait a bit between runs
            await new Promise(resolve => setTimeout(resolve, 2000));
        } catch (error) {
            console.error(`Error processing ${product.title}:`, error);
        }
    }

    console.log('\n=== Mock Pipeline Complete ===');
    console.log('Check the X-Ray dashboard to see captured data!');
}

if (require.main === module) {
    main().catch(console.error);
}

module.exports = MockCompetitorPipeline;
