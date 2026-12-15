import { Env, GameRoom } from './server/gameRoom';
import { Lobby } from './server/lobby';

export { GameRoom, Lobby };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/rooms') {
      const lobbyId = env.LOBBY.idFromName('global');
      const stub = env.LOBBY.get(lobbyId);
      const response = await stub.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    if (url.pathname === '/ws') {
      const roomCode = (url.searchParams.get('room') || 'MAIN')
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 8) || 'MAIN';
      const id = env.GAME_ROOM.idFromName(roomCode);
      const stub = env.GAME_ROOM.get(id);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
