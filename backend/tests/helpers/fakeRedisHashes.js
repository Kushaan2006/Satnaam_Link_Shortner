// In-memory stand-in for the Upstash hash commands used for click counting.
// multi() queues commands and exec() applies them together, like MULTI/EXEC.
export const createFakeRedis = () => {
  const hashes = new Map(); // key -> { field: number }

  const commands = {
    hincrby: (key, field, by) => {
      const hash = hashes.get(key) ?? {};
      hash[field] = (hash[field] ?? 0) + by;
      hashes.set(key, hash);
      return hash[field];
    },
    // Upstash returns null for a missing hash.
    hgetall: (key) => (hashes.has(key) ? { ...hashes.get(key) } : null),
    del: (key) => (hashes.delete(key) ? 1 : 0),
  };

  const redis = {
    hashes,
    failNextExec: false,
    hincrby: async (...args) => commands.hincrby(...args),
    multi: () => {
      const queued = [];
      const tx = {};
      for (const name of Object.keys(commands)) {
        tx[name] = (...args) => (queued.push([name, args]), tx);
      }
      tx.exec = async () => {
        if (redis.failNextExec) {
          redis.failNextExec = false;
          throw new Error("Redis down");
        }
        return queued.map(([name, args]) => commands[name](...args));
      };
      return tx;
    },
  };
  return redis;
};
