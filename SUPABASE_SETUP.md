# Supabase Setup Guide for X-Ray System

This guide will help you configure the X-Ray Decision Intelligence System to use your Supabase cloud database.

## Step 1: Get Your Supabase Connection Details

1. Go to your Supabase project dashboard: https://app.supabase.com
2. Navigate to **Settings** > **Database**
3. Scroll down to **Connection string** section
4. Copy the **Connection string** (it will look like this):
   ```
   postgres://postgres:[YOUR-PASSWORD]@db.xxxxxxxxxxxxx.supabase.co:5432/postgres
   ```

## Step 2: Extract Connection Details

From the connection string, extract these values:
- **DB_HOST**: `db.xxxxxxxxxxxxx.supabase.co` (the part after `@` and before `:5432`)
- **DB_PORT**: `5432` (default PostgreSQL port)
- **DB_NAME**: `postgres` (default Supabase database name)
- **DB_USER**: `postgres` (default user)
- **DB_PASSWORD**: Your Supabase project password

## Step 3: Create .env File

Create a `.env` file in the `xray-system` directory:

```bash
cd /Users/vimalm/Desktop/Vimal/equalcollective/xray-system
cp .env.example .env
```

Then edit the `.env` file with your Supabase credentials:

```bash
# Supabase Database Configuration
DB_HOST=db.xxxxxxxxxxxxx.supabase.co
DB_PORT=5432
DB_NAME=postgres
DB_USER=postgres
DB_PASSWORD=your-actual-password-here

# Server Configuration
PORT=4000
NODE_ENV=development

# Storage Configuration
STORAGE_TYPE=local
ARTIFACTS_DIR=./artifacts

# Artifact TTL (in days)
ARTIFACT_TTL_DAYS=30
FULL_SNAPSHOT_TTL_DAYS=7

# Intelligence Engine Configuration
ANALYSIS_INTERVAL_MS=60000
ANALYSIS_BATCH_SIZE=100
FAILURE_PATTERN_MIN_FREQUENCY=3
RULE_PROMOTION_THRESHOLD=10

# Anomaly Thresholds
DROP_RATE_THRESHOLD=0.95
SIMILARITY_THRESHOLD=0.55
DISAGREEMENT_THRESHOLD=0.7

# SDK Configuration
SDK_BUFFER_SIZE=100
SDK_FLUSH_INTERVAL_MS=5000
SDK_MAX_RETRIES=3

# API Configuration
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=1000
```

## Step 4: Initialize Database Schema

Run the database initialization script to create all required tables:

```bash
npm run db:init
```

This will create:
- 7 tables (runs, steps, step_signals, s3_artifacts, failure_patterns, rule_overrides, anomaly_flags)
- Optimized indexes
- Triggers and functions
- Analytical views

**Expected Output:**
```
Initializing X-Ray Intelligence database...
✓ Database schema created successfully
✓ Tables: runs, steps, step_signals, s3_artifacts, failure_patterns, rule_overrides, anomaly_flags
✓ Indexes created for optimal query performance
✓ Triggers and functions installed
✓ Views created for analytics

Created tables:
  - anomaly_flags
  - failure_patterns
  - rule_overrides
  - runs
  - s3_artifacts
  - step_signals
  - steps
```

## Step 5: Verify Database Connection

You can verify the tables were created by:

1. Going to your Supabase dashboard
2. Click on **Table Editor** in the left sidebar
3. You should see all 7 tables listed

Or run a quick test:

```bash
node -e "require('dotenv').config(); const db = require('./backend/database/db'); db.healthCheck().then(healthy => console.log('DB Health:', healthy ? 'Connected ✓' : 'Failed ✗')).finally(() => process.exit())"
```

## Step 6: Start the System

Now you can start all components:

### Terminal 1: Start API Server
```bash
npm run dev
```

### Terminal 2: Start Intelligence Engine
```bash
npm run intelligence:start
```

### Terminal 3: Run Mock Pipeline (for testing)
```bash
npm run test:pipeline
```

### Terminal 4: Start Frontend Dashboard
```bash
cd frontend
npm install
npm start
```

## Troubleshooting

### Connection Refused Error
If you see `ECONNREFUSED`, check:
- Your Supabase project is active (not paused)
- DB_HOST is correct (should be `db.xxxxx.supabase.co`)
- DB_PASSWORD is correct
- Your IP is allowed (Supabase allows all IPs by default)

### Authentication Failed
If you see `role "postgres" does not exist`:
- Double-check your DB_PASSWORD
- Make sure you're using the database password, not your Supabase account password

### SSL/TLS Errors
Supabase requires SSL. The connection pool is configured to handle this automatically, but if you encounter issues, you can add to your `.env`:
```bash
DB_SSL=true
```

## Supabase-Specific Notes

1. **Connection Pooling**: Supabase has connection limits. The default pool size (2-10) is appropriate for development.

2. **Free Tier Limits**: 
   - Max 500MB database size
   - Max 2GB bandwidth per month
   - Pauses after 1 week of inactivity

3. **Performance**: Supabase databases are optimized for read-heavy workloads. The X-Ray system's write buffering helps minimize connection overhead.

4. **Backups**: Supabase automatically backs up your database daily (on paid plans).

## Next Steps

Once connected, proceed with the main walkthrough to test the system:
- Review [walkthrough.md](file:///Users/vimalm/.gemini/antigravity/brain/6effc355-0c2b-4bf4-b648-e7982623a51e/walkthrough.md)
- Run the mock pipeline
- Explore the dashboard at http://localhost:3000
