const fs = require('fs').promises;
const path = require('path');
const { pool } = require('./db');

async function initializeDatabase() {
    console.log('Initializing X-Ray Intelligence database...');

    try {
        // Read schema file
        const schemaPath = path.join(__dirname, 'schema.sql');
        const schema = await fs.readFile(schemaPath, 'utf8');

        // Execute schema
        await pool.query(schema);

        console.log('✓ Database schema created successfully');
        console.log('✓ Tables: runs, steps, step_signals, s3_artifacts, failure_patterns, rule_overrides, anomaly_flags');
        console.log('✓ Indexes created for optimal query performance');
        console.log('✓ Triggers and functions installed');
        console.log('✓ Views created for analytics');

        // Verify tables
        const result = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);

        console.log('\nCreated tables:');
        result.rows.forEach(row => {
            console.log(`  - ${row.table_name}`);
        });

        process.exit(0);
    } catch (error) {
        console.error('Database initialization failed:', error);
        process.exit(1);
    }
}

initializeDatabase();
