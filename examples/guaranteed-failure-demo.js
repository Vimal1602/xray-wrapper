const XRayClient = require('../backend/xray-sdk');

/**
 * Guaranteed Failure Demo
 * This pipeline ALWAYS triggers a hallucination to demonstrate X-Ray detection
 */
class GuaranteedFailurePipeline {
    constructor() {
        this.xray = new XRayClient({
            apiUrl: 'http://localhost:4000/api',
            enabled: true
        });
    }

    async run() {
        console.log('\n=== GUARANTEED FAILURE DEMO ===');
        console.log('Product: iPhone 14 Pro Max Case - Silicone Black\n');

        const runId = await this.xray.startRun({
            pipeline_name: 'guaranteed_failure_demo',
            product_id: 'demo_123',
            metadata: { demo: true }
        });

        const startTime = Date.now();

        try {
            // STEP 1: Categorization with GUARANTEED HALLUCINATION
            console.log('[Step 1] Categorization...');
            const stepStart = Date.now();

            const product = {
                id: 'demo_123',
                title: 'iPhone 14 Pro Max Case - Silicone Black'
            };

            // LLM hallucinates (GUARANTEED)
            const llmOutput = 'Laptop Accessories';  // WRONG!
            const ruleOutput = 'Phone Cases';         // CORRECT
            const mlOutput = 'Phone Cases';           // CORRECT

            console.log(`  ❌ LLM Output: ${llmOutput} (HALLUCINATION!)`);
            console.log(`  ✅ Rule Output: ${ruleOutput}`);
            console.log(`  ✅ ML Output: ${mlOutput}`);
            console.log(`  ⚠️  DISAGREEMENT DETECTED: LLM isolated from consensus\n`);

            // Record step with disagreement signal
            await this.xray.recordStep(runId, {
                step_name: 'categorization',
                step_type: 'categorization',
                input_count: 1,
                output_count: 1,
                duration_ms: Date.now() - stepStart,
                confidence_score: 0.65,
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

            // STEP 2: Recall (using wrong category)
            console.log('[Step 2] Candidate Recall...');
            const candidates = this._generateMockCandidates('Laptop Accessories', 5000);
            console.log(`  Recalled ${candidates.length} candidates`);
            console.log(`  ⚠️  All candidates are LAPTOP ACCESSORIES (wrong category!)\n`);

            await this.xray.recordStep(runId, {
                step_name: 'vector_recall',
                step_type: 'recall',
                input_count: 1000000,
                output_count: candidates.length,
                duration_ms: 50,
                confidence_score: 0.92
            });

            // STEP 3: Hard Filtering (MASSIVE REJECTION)
            console.log('[Step 3] Hard Filtering...');
            const filtered = [];
            const rejectionBreakdown = {
                category_mismatch: 0,
                price_outlier: 0,
                out_of_stock: 0
            };

            for (const candidate of candidates) {
                // Reject if category doesn't match phone cases
                if (candidate.category !== 'Phone Cases') {
                    rejectionBreakdown.category_mismatch++;
                } else if (Math.abs(candidate.price - 25) > 15) {
                    rejectionBreakdown.price_outlier++;
                } else if (!candidate.in_stock) {
                    rejectionBreakdown.out_of_stock++;
                } else {
                    filtered.push(candidate);
                }
            }

            const dropRate = 1.0 - (filtered.length / candidates.length);

            console.log(`  Filtered to ${filtered.length} candidates`);
            console.log(`  ❌ DROP RATE: ${(dropRate * 100).toFixed(1)}% (MASSIVE DROP!)`);
            console.log(`  Rejections:`, rejectionBreakdown);
            console.log(`  ⚠️  UPSTREAM FAILURE SUSPECTED\n`);

            await this.xray.recordStep(runId, {
                step_name: 'hard_filter',
                step_type: 'filter',
                input_count: candidates.length,
                output_count: filtered.length,
                duration_ms: 75,
                rejection_data: {
                    input_count: candidates.length,
                    output_count: filtered.length,
                    rejection_breakdown: rejectionBreakdown
                },
                rejection_breakdown: rejectionBreakdown,
                rejection_samples: {
                    category_mismatch: candidates.slice(0, 10).map(c => ({
                        id: c.id,
                        title: c.title,
                        category: c.category,
                        rejection_details: 'Expected Phone Cases, got Laptop Accessories'
                    }))
                }
            });

            // STEP 4: Ranking (with few candidates)
            console.log('[Step 4] Ranking...');
            const ranked = filtered.map((c, i) => ({ ...c, score: Math.random(), rank: i + 1 }));
            ranked.sort((a, b) => b.score - a.score);

            console.log(`  Ranked ${ranked.length} candidates`);
            if (ranked.length === 0) {
                console.log(`  ❌ NO CANDIDATES TO RANK!\n`);
            }

            await this.xray.recordStep(runId, {
                step_name: 'ml_ranking',
                step_type: 'rank',
                input_count: filtered.length,
                output_count: ranked.length,
                duration_ms: 30,
                confidence_score: 0.45,
                candidates: ranked.slice(0, 50)
            });

            // STEP 5: Final Selection
            console.log('[Step 5] Final Selection...');
            const selected = ranked.length > 0 ? ranked[0] : null;

            if (selected) {
                console.log(`  Selected: ${selected.title}`);
            } else {
                console.log(`  ❌ NO COMPETITOR SELECTED (COMPLETE FAILURE)\n`);
            }

            await this.xray.recordStep(runId, {
                step_name: 'final_selection',
                step_type: 'select',
                input_count: ranked.length,
                output_count: selected ? 1 : 0,
                duration_ms: 5,
                confidence_score: selected ? selected.score : 0
            });

            const totalDuration = Date.now() - startTime;
            console.log(`\n✗ Pipeline completed in ${totalDuration}ms with FAILURES`);

            // Print Summary
            console.log('\n=== FAILURE SUMMARY ===');
            console.log('✗ LLM Hallucination: "Laptop Accessories" instead of "Phone Cases"');
            console.log('✗ Disagreement Signal: LLM isolated from rule+ML consensus');
            console.log(`✗ Massive Drop Rate: ${(dropRate * 100).toFixed(1)}%`);
            console.log('✗ Rejection Signal: 95%+ rejected for category_mismatch');
            console.log('✗ Root Cause: Categorization step (LLM hallucination)');
            console.log('\n📊 Check X-Ray dashboard to see:');
            console.log('   - Anomaly flags');
            console.log('   - Signal data (disagreement, rejection)');
            console.log('   - Potential failure pattern detection');

        } catch (error) {
            console.error('Pipeline error:', error);
        } finally {
            await this.xray.close();
        }
    }

    _generateMockCandidates(category, count) {
        const candidates = [];
        for (let i = 0; i < count; i++) {
            candidates.push({
                id: `prod_${i}`,
                title: `${category} Product ${i}`,
                category: category,
                price: 10 + Math.random() * 90,
                brand: Math.random() < 0.8 ? 'BrandA' : 'BrandB',
                in_stock: Math.random() < 0.95
            });
        }
        return candidates;
    }

    _mockEmbedding(text) {
        const hash = text.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
        return Array(128).fill(0).map((_, i) => Math.sin(hash + i) * 0.5 + 0.5);
    }
}

// Run demo
async function main() {
    const demo = new GuaranteedFailurePipeline();
    await demo.run();
}

if (require.main === module) {
    main().catch(console.error);
}

module.exports = GuaranteedFailurePipeline;
