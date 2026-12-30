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

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/api/inscripcion") {
      try { return await guardar(request, env); }
      catch (e) { console.error("No se pudo guardar la inscripción:", e.message); return responder(500, { ok: false }); }
    }
    return env.ASSETS.fetch(request);
  },
};
