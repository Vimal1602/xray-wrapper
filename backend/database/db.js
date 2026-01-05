const { Pool } = require('pg');
require('dotenv').config();

// PostgreSQL connection pool
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'xray_intelligence',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  min: parseInt(process.env.DB_POOL_MIN || '2'),
  max: parseInt(process.env.DB_POOL_MAX || '10'),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  // Force IPv4 to avoid IPv6 connection issues
  family: 4,
  // SSL configuration for Supabase
  ssl: process.env.DB_HOST?.includes('supabase.co') ? {
    rejectUnauthorized: false
  } : false
});

// Connection error handling
pool.on('error', (err) => {
  console.error('Unexpected database error:', err);
  process.exit(-1);
});

// Test connection
pool.on('connect', () => {
  console.log('Database connection established');
});

/**
 * Execute a query with parameters
 * @param {string} text - SQL query
 * @param {Array} params - Query parameters
 * @returns {Promise<Object>} Query result
 */
async function query(text, params) {
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    const duration = Date.now() - start;

    if (process.env.NODE_ENV === 'development') {
      console.log('Executed query', { text, duration, rows: res.rowCount });
    }

    return res;
  } catch (error) {
    console.error('Database query error:', error);
    throw error;
  }
}

/**
 * Get a client from the pool for transactions
 * @returns {Promise<Object>} Database client
 */
async function getClient() {
  const client = await pool.connect();
  const query = client.query.bind(client);
  const release = client.release.bind(client);

  // Set a timeout of 5 seconds for transactions
  const timeout = setTimeout(() => {
    console.error('A client has been checked out for more than 5 seconds!');
  }, 5000);

  // Monkey patch the release method to clear timeout
  client.release = () => {
    clearTimeout(timeout);
    client.release = release;
    return release();
  };

  return client;
}

/**
 * Execute a transaction
 * @param {Function} callback - Transaction callback function
 * @returns {Promise<any>} Transaction result
 */
async function transaction(callback) {
  const client = await getClient();

  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Insert a single row and return the inserted record
 * @param {string} table - Table name
 * @param {Object} data - Data to insert
 * @returns {Promise<Object>} Inserted record
 */
async function insertOne(table, data) {
  const keys = Object.keys(data);
  const values = Object.values(data);
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');

  const text = `
    INSERT INTO ${table} (${keys.join(', ')})
    VALUES (${placeholders})
    RETURNING *
  `;

  const result = await query(text, values);
  return result.rows[0];
}

/**
 * Update a record by ID
 * @param {string} table - Table name
 * @param {string} id - Record ID
 * @param {Object} data - Data to update
 * @returns {Promise<Object>} Updated record
 */
async function updateById(table, id, data) {
  const keys = Object.keys(data);
  const values = Object.values(data);
  const setClause = keys.map((key, i) => `${key} = $${i + 2}`).join(', ');

  const text = `
    UPDATE ${table}
    SET ${setClause}, updated_at = NOW()
    WHERE id = $1
    RETURNING *
  `;

  const result = await query(text, [id, ...values]);
  return result.rows[0];
}

/**
 * Find records with conditions
 * @param {string} table - Table name
 * @param {Object} conditions - Where conditions
 * @param {Object} options - Query options (limit, offset, orderBy)
 * @returns {Promise<Array>} Found records
 */
async function find(table, conditions = {}, options = {}) {
  const keys = Object.keys(conditions);
  const values = Object.values(conditions);

  let whereClause = '';
  if (keys.length > 0) {
    whereClause = 'WHERE ' + keys.map((key, i) => `${key} = $${i + 1}`).join(' AND ');
  }

  let orderClause = '';
  if (options.orderBy) {
    orderClause = `ORDER BY ${options.orderBy}`;
  }

  let limitClause = '';
  if (options.limit) {
    limitClause = `LIMIT ${options.limit}`;
  }

  let offsetClause = '';
  if (options.offset) {
    offsetClause = `OFFSET ${options.offset}`;
  }

  const text = `
    SELECT * FROM ${table}
    ${whereClause}
    ${orderClause}
    ${limitClause}
    ${offsetClause}
  `;

  const result = await query(text, values);
  return result.rows;
}

/**
 * Find a single record by ID
 * @param {string} table - Table name
 * @param {string} id - Record ID
 * @returns {Promise<Object|null>} Found record or null
 */
async function findById(table, id) {
  const text = `SELECT * FROM ${table} WHERE id = $1`;
  const result = await query(text, [id]);
  return result.rows[0] || null;
}

/**
 * Check database connection health
 * @returns {Promise<boolean>} Connection status
 */
async function healthCheck() {
  try {
    await query('SELECT 1');
    return true;
  } catch (error) {
    console.error('Database health check failed:', error);
    return false;
  }
}

/**
 * Close all database connections
 */
async function close() {
  await pool.end();
  console.log('Database pool closed');
}

module.exports = {
  query,
  getClient,
  transaction,
  insertOne,
  updateById,
  find,
  findById,
  healthCheck,
  close,
  pool
};
