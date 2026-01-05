#!/usr/bin/env node

// Diagnostic script to check Supabase configuration
require('dotenv').config();

console.log('=== X-Ray System - Supabase Configuration Check ===\n');

console.log('Current .env configuration:');
console.log('DB_HOST:', process.env.DB_HOST || '(not set)');
console.log('DB_PORT:', process.env.DB_PORT || '(not set)');
console.log('DB_NAME:', process.env.DB_NAME || '(not set)');
console.log('DB_USER:', process.env.DB_USER || '(not set)');
console.log('DB_PASSWORD:', process.env.DB_PASSWORD ? '***' + process.env.DB_PASSWORD.slice(-4) : '(not set)');
console.log('');

// Check if values look correct
const issues = [];

if (!process.env.DB_HOST) {
    issues.push('❌ DB_HOST is not set');
} else if (process.env.DB_HOST.includes('postgresql://')) {
    issues.push('❌ DB_HOST contains full connection string - should only be hostname (e.g., db.xxxxx.supabase.co)');
} else if (!process.env.DB_HOST.includes('supabase.co')) {
    issues.push('⚠️  DB_HOST does not look like a Supabase hostname');
} else {
    console.log('✅ DB_HOST looks correct');
}

if (!process.env.DB_PASSWORD) {
    issues.push('❌ DB_PASSWORD is not set');
} else {
    console.log('✅ DB_PASSWORD is set');
}

if (process.env.DB_NAME !== 'postgres') {
    issues.push('⚠️  DB_NAME should be "postgres" for Supabase');
}

if (process.env.DB_USER !== 'postgres') {
    issues.push('⚠️  DB_USER should be "postgres" for Supabase');
}

if (issues.length > 0) {
    console.log('\nIssues found:');
    issues.forEach(issue => console.log(issue));
    console.log('\nPlease fix your .env file before proceeding.');
    process.exit(1);
}

console.log('\n=== Testing Database Connection ===\n');

const { Pool } = require('pg');
const pool = new Pool({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: { rejectUnauthorized: false } // Required for Supabase
});

pool.query('SELECT NOW() as current_time, version() as pg_version')
    .then(result => {
        console.log('✅ Database connection successful!');
        console.log('Server time:', result.rows[0].current_time);
        console.log('PostgreSQL version:', result.rows[0].pg_version.split(' ')[0] + ' ' + result.rows[0].pg_version.split(' ')[1]);
        console.log('\n=== Checking Existing Tables ===\n');

        return pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    })
    .then(result => {
        if (result.rows.length > 0) {
            console.log('Found existing tables:');
            result.rows.forEach(row => console.log('  -', row.table_name));
            console.log('\n⚠️  Database already has tables. Run with --force to recreate them.');
        } else {
            console.log('No existing tables found.');
            console.log('\n✅ Ready to initialize! Run: npm run db:init');
        }
        process.exit(0);
    })
    .catch(err => {
        console.log('❌ Database connection failed!');
        console.log('\nError:', err.message);
        console.log('\nCommon issues:');
        console.log('1. Wrong password - check your Supabase dashboard');
        console.log('2. Wrong hostname - should be db.xxxxx.supabase.co');
        console.log('3. Project is paused - check Supabase dashboard');
        console.log('4. IP not allowed - Supabase allows all IPs by default');
        process.exit(1);
    });
