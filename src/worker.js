// La web es estática (carpeta public). Este Worker solo atiende el envío del
// formulario de inscripción y guarda una copia en el KV "INSCRIPCIONES".
// Las copias se leen en el panel de Cloudflare; no hay ninguna dirección pública que las muestre.
const LIMITES = { nombre: 120, email: 200, whatsapp: 40, pregunta: 2000 };
const responder = (status, cuerpo) => Response.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

async function guardar(request, env) {
  if (request.method !== "POST") return responder(405, { ok: false });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return responder(403, { ok: false });
  const texto = await request.text();
  if (texto.length > 10000) return responder(413, { ok: false });
  let datos;
  try { datos = JSON.parse(texto); } catch { return responder(400, { ok: false }); }
  if (!datos || typeof datos !== "object") return responder(400, { ok: false });

  const d = {};
  for (const campo in LIMITES) d[campo] = String(datos[campo] ?? "").trim().slice(0, LIMITES[campo]);
  if (!d.nombre || !/^\S+@\S+\.\S+$/.test(d.email) || d.whatsapp.replace(/\D/g, "").length < 8) return responder(400, { ok: false });

  // Hora de Argentina (UTC-3), para que la lista quede ordenada por fecha.
  const fecha = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
  const clave = `${fecha} · ${d.nombre.slice(0, 60)} · ${crypto.randomUUID().slice(0, 4)}`;
  await env.INSCRIPCIONES.put(clave, JSON.stringify({ fecha, ...d }, null, 2));
  return responder(200, { ok: true });
}

// Safari (iPhone) solo reproduce un video si el servidor responde por partes (Range),
// y los archivos estáticos no lo hacen: para esos videos se arma acá la respuesta 206.
async function video(request, env) {
  const res = await env.ASSETS.fetch(new Request(request.url, { method: request.method }));
  if (request.method !== "GET" || res.status !== 200 || !(res.headers.get("Content-Type") || "").startsWith("video/")) return res;
  const headers = new Headers(res.headers);
  headers.set("Accept-Ranges", "bytes");
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
  if (!m || (!m[1] && !m[2])) return new Response(res.body, { status: 200, headers });
  const datos = await res.arrayBuffer();
  const total = datos.byteLength;
  const desde = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  const hasta = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  if (desde > hasta) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
  headers.set("Content-Range", `bytes ${desde}-${hasta}/${total}`);
  headers.set("Content-Length", String(hasta - desde + 1));
  return new Response(datos.slice(desde, hasta + 1), { status: 206, headers });
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/api/inscripcion") {
      try { return await guardar(request, env); }
      catch (e) { console.error("No se pudo guardar la inscripción:", e.message); return responder(500, { ok: false }); }
    }
    if (new URL(request.url).pathname.startsWith("/img/juanma/")) return video(request, env);
    return env.ASSETS.fetch(request);
  },
};
