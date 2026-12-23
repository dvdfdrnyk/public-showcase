import mongoose from 'mongoose';
import { isDemoMode } from './demo';
import { connectDemoDatabase } from './demo-db';
import { buildIndexesOnce, forgetIndexBuilds } from './model-indexes';

/**
 * Builds the indexes of every model compiled on the default connection, once
 * it is open (lib/model-indexes.ts says why mongoose's own build misses them).
 * Repeated connects cost a map lookup per model; a model compiled since the
 * last connect gets its build here.
 */
function buildIndexes(): Promise<void> {
  const conn = mongoose.connection;
  return buildIndexesOnce(conn, conn.modelNames().map((name) => conn.model(name)));
}

// Disable command buffering globally — operations will fail immediately if not connected
// This must be set before any models are compiled
mongoose.set('bufferCommands', false);

// Update validators on every update (updateOne, findOneAndUpdate, replaceOne,
// …), so the schemas' limits (lib/limits.ts) hold for updates as they do for
// create and save. They check only the paths an update names, and a `$push` or
// `$addToSet` only the pushed items: routes cap array growth in their filters.
// A call that passes `runValidators: false` still opts out. lib/demo-db.ts
// sets the same, for the demo copy's connections (they share this mongoose).
mongoose.set('runValidators', true);

declare global {
   
  var mongooseConnection: {
    conn: typeof mongoose | null;
    promise: Promise<typeof mongoose> | null;
  };
}

// Use a unique global key to avoid conflicts with other mongoose globals
const cached = global.mongooseConnection ?? { conn: null, promise: null };
global.mongooseConnection = cached;

export async function connectDB(): Promise<typeof mongoose> {
  const MONGODB_URI = process.env.MONGODB_URI;

  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI environment variable is not set');
  }

  // The demo copy never opens the default connection: its models resolve, per
  // request, to an access code's own database on a connection of its own
  // (lib/demo-db.ts).
  if (isDemoMode()) {
    await connectDemoDatabase();
    return mongoose;
  }

  // If already connected and connection is ready, return immediately
  if (cached.conn && mongoose.connection.readyState === 1) {
    await buildIndexes();
    return cached.conn;
  }

  // If connection is connecting (readyState === 2), wait for existing promise
  if (cached.promise && mongoose.connection.readyState === 2) {
    cached.conn = await cached.promise;
    await buildIndexes();
    return cached.conn;
  }

  // If disconnected or no promise, create new connection
  if (!cached.promise || mongoose.connection.readyState === 0) {
    forgetIndexBuilds(mongoose.connection);
    cached.promise = mongoose.connect(MONGODB_URI, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 10000, // Fail fast if can't reach server
      socketTimeoutMS: 45000,
    });
  }

  try {
    cached.conn = await cached.promise;
    await buildIndexes();
    return cached.conn;
  } catch (error) {
    // Reset cache on connection failure so next call retries
    cached.promise = null;
    cached.conn = null;
    throw error;
  }
}
