if (!globalThis.Iterator) {
  globalThis.Iterator = class Iterator {
    constructor(next) {
      this.next = next;
    }

    [Symbol.iterator]() {
      return this;
    }
  };
}

if (typeof globalThis.Iterator.prototype.join !== 'function') {
  Object.defineProperty(globalThis.Iterator.prototype, 'join', {
    configurable: true,
    writable: true,
    value(separator = ',') {
      return [...this].join(separator);
    },
  });
}

if (typeof Promise.withResolvers !== 'function') {
  Object.defineProperty(Promise, 'withResolvers', {
    configurable: true,
    writable: true,
    value() {
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    },
  });
}

if (typeof Promise.try !== 'function') {
  Object.defineProperty(Promise, 'try', {
    configurable: true,
    writable: true,
    value(callback, ...args) {
      return new Promise((resolve) => resolve(callback(...args)));
    },
  });
}

if (typeof URL.parse !== 'function') {
  Object.defineProperty(URL, 'parse', {
    configurable: true,
    writable: true,
    value(input, base) {
      try {
        return new URL(input, base);
      } catch {
        return null;
      }
    },
  });
}

if (typeof Map.prototype.getOrInsertComputed !== 'function') {
  Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
    configurable: true,
    writable: true,
    value(key, callback) {
      if (this.has(key)) return this.get(key);
      const value = callback(key);
      this.set(key, value);
      return value;
    },
  });
}

if (typeof Math.sumPrecise !== 'function') {
  Object.defineProperty(Math, 'sumPrecise', {
    configurable: true,
    writable: true,
    value(values) {
      let sum = 0;
      let compensation = 0;
      for (const value of values) {
        const adjusted = Number(value) - compensation;
        const next = sum + adjusted;
        compensation = next - sum - adjusted;
        sum = next;
      }
      return sum;
    },
  });
}

if (typeof Uint8Array.fromBase64 !== 'function') {
  Object.defineProperty(Uint8Array, 'fromBase64', {
    configurable: true,
    writable: true,
    value(input) {
      const binary = atob(String(input || ''));
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      return bytes;
    },
  });
}

if (typeof Uint8Array.prototype.toBase64 !== 'function') {
  Object.defineProperty(Uint8Array.prototype, 'toBase64', {
    configurable: true,
    writable: true,
    value() {
      let binary = '';
      for (let index = 0; index < this.length; index += 1) {
        binary += String.fromCharCode(this[index]);
      }
      return btoa(binary);
    },
  });
}
