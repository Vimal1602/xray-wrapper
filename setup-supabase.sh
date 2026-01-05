#!/bin/bash

# X-Ray System - Supabase Configuration Helper
# This script helps you configure your .env file for Supabase

echo "================================================"
echo "X-Ray System - Supabase Configuration"
echo "================================================"
echo ""
echo "Please have your Supabase connection details ready."
echo "You can find them at: https://app.supabase.com"
echo "Go to: Settings > Database > Connection string"
echo ""
echo "Your connection string looks like:"
echo "postgres://postgres:[PASSWORD]@db.xxxxx.supabase.co:5432/postgres"
echo ""
echo "================================================"
echo ""

# Check if .env already exists
if [ -f .env ]; then
    echo "⚠️  .env file already exists!"
    read -p "Do you want to overwrite it? (y/n): " overwrite
    if [ "$overwrite" != "y" ]; then
        echo "Cancelled. Please edit .env manually."
        exit 0
    fi
fi

# Get Supabase details
echo "Enter your Supabase connection details:"
echo ""

read -p "DB_HOST (e.g., db.xxxxx.supabase.co): " db_host
read -p "DB_PASSWORD (your Supabase password): " db_password

# Create .env file
cat > .env << EOF
# Supabase Database Configuration
DB_HOST=$db_host
DB_PORT=5432
DB_NAME=postgres
DB_USER=postgres
DB_PASSWORD=$db_password
DB_POOL_MIN=2
DB_POOL_MAX=10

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
EOF

echo ""
echo "✅ .env file created successfully!"
echo ""
echo "Testing database connection..."
echo ""

# Test connection
node -e "
require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD
});

pool.query('SELECT NOW()')
  .then(() => {
    console.log('✅ Database connection successful!');
    console.log('');
    console.log('Next steps:');
    console.log('1. Run: npm run db:init');
    console.log('2. Run: npm run dev');
    console.log('3. Run: npm run intelligence:start (in a new terminal)');
    console.log('4. Run: npm run test:pipeline (in a new terminal)');
    process.exit(0);
  })
  .catch(err => {
    console.log('❌ Database connection failed!');
    console.log('Error:', err.message);
    console.log('');
    console.log('Please check:');
    console.log('- DB_HOST is correct');
    console.log('- DB_PASSWORD is correct');
    console.log('- Your Supabase project is active (not paused)');
    process.exit(1);
  });
"

echo ""
echo "================================================"
