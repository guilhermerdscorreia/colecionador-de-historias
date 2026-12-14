// Worker do Colecionador de Livros.
// Serve o site (arquivos estáticos de _site) e responde só a /api/ao-vivo: contador de visitantes ativos.
// Cada aba aberta do site manda um "estou aqui" a cada 60 s; conta quem mandou nos últimos 150 s.
// Nada é gravado em disco e nenhum dado pessoal é guardado: só um código aleatório da aba, esquecido em minutos.
import { DurableObject } from 'cloudflare:workers';

const JANELA_MS = 150 * 1000;

export class Presenca extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vistos = new Map(); // código da aba -> último sinal (ms)
  }

  contar() {
    const limite = Date.now() - JANELA_MS;
    for (const [id, t] of this.vistos) if (t < limite) this.vistos.delete(id);
    return this.vistos.size;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').slice(0, 40);
    if (request.method === 'POST' && /^[a-z0-9]{8,40}$/i.test(id)) {
      if (this.vistos.size < 50000 || this.vistos.has(id)) this.vistos.set(id, Date.now());
    }
    return Response.json({ ativos: this.contar() }, { headers: { 'cache-control': 'no-store' } });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ao-vivo') {
      if (request.method !== 'GET' && request.method !== 'POST') return new Response(null, { status: 405 });
      const stub = env.PRESENCA.get(env.PRESENCA.idFromName('site'));
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
