// Caché en memoria con vencimiento y deduplicación de peticiones en curso:
// si 20 personas piden lo mismo a la vez, se hace una sola descarga y todas comparten el resultado.
// Los errores no se guardan: la siguiente petición vuelve a intentarlo.
const store = new Map();
const inflight = new Map();

async function cached(key, ttlMs, loader) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.time < ttlMs) return hit.value;
  if (inflight.has(key)) return inflight.get(key);

  const promise = loader()
    .then((value) => {
      store.set(key, { time: Date.now(), value });
      return value;
    })
    .finally(() => inflight.delete(key));

  inflight.set(key, promise);
  return promise;
}

module.exports = { cached };
