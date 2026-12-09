import { MongoClient, ObjectId } from 'mongodb';

const { MONGODB_URI, MONGODB_DB = 'posters-batch' } = process.env;
if (!MONGODB_URI) throw new Error('Saknar MONGODB_URI i .env');

const client = new MongoClient(MONGODB_URI);
let collection = null;

async function logs() {
  if (!collection) {
    await client.connect();
    collection = client.db(MONGODB_DB).collection('batchLogs');
    await collection.createIndex({ createdAt: -1 });
  }
  return collection;
}

export async function insertLog(entry) {
  const col = await logs();
  const { insertedId } = await col.insertOne({ ...entry, createdAt: new Date() });
  return insertedId.toString();
}

export async function updateLog(id, fields) {
  const col = await logs();
  await col.updateOne({ _id: new ObjectId(id) }, { $set: fields });
}

export async function listLogs(limit = 100) {
  const col = await logs();
  return col
    .find({}, { projection: { changes: 0 } })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

export async function getLog(id) {
  if (!ObjectId.isValid(id)) return null;
  const col = await logs();
  return col.findOne({ _id: new ObjectId(id) });
}
