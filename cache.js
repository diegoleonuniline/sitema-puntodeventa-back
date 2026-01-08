const cache = {
  data: new Map(),
  ttl: new Map(),

  set(key, value, ttlSeconds = 300) {
    this.data.set(key, value);
    this.ttl.set(key, Date.now() + (ttlSeconds * 1000));
  },

  get(key) {
    if (!this.data.has(key)) return null;
    if (Date.now() > this.ttl.get(key)) {
      this.data.delete(key);
      this.ttl.delete(key);
      return null;
    }
    return this.data.get(key);
  },

  del(key) {
    this.data.delete(key);
    this.ttl.delete(key);
  },

  invalidate(pattern) {
    for (const key of this.data.keys()) {
      if (key.includes(pattern)) {
        this.data.delete(key);
        this.ttl.delete(key);
      }
    }
  },

  clear() {
    this.data.clear();
    this.ttl.clear();
  }
};

module.exports = cache;
