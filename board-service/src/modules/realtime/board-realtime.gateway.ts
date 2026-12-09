import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

export interface BoardChangedPayload {
  eventId: string;
  projectId: string;
  actorId: string;
  actorName?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  occurredAt: string;
}

@WebSocketGateway({
  namespace: '/board',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class BoardRealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(BoardRealtimeGateway.name);

  @WebSocketServer()
  server?: Server;

  handleConnection(client: Socket) {
    this.logger.debug(`Board socket connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Board socket disconnected: ${client.id}`);
  }

  @SubscribeMessage('board:join')
  async handleJoinProject(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { projectId?: string },
  ) {
    const projectId =
      typeof payload?.projectId === 'string' ? payload.projectId.trim() : '';
    if (!projectId) {
      return { ok: false };
    }
    const room = this.projectRoom(projectId);
    await client.join(room);
    return { ok: true, room };
  }

  @SubscribeMessage('board:leave')
  async handleLeaveProject(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { projectId?: string },
  ) {
    const projectId =
      typeof payload?.projectId === 'string' ? payload.projectId.trim() : '';
    if (!projectId) {
      return { ok: false };
    }
    const room = this.projectRoom(projectId);
    await client.leave(room);
    return { ok: true, room };
  }

  emitBoardChanged(projectId: string, payload: BoardChangedPayload) {
    if (!this.server || !projectId) {
      return;
    }
    this.server.to(this.projectRoom(projectId)).emit('board:changed', payload);
  }

  private projectRoom(projectId: string) {
    return `project:${projectId}`;
  }
}

