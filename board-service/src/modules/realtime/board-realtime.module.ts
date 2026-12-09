import { Global, Module } from '@nestjs/common';
import { BoardRealtimeGateway } from './board-realtime.gateway';

@Global()
@Module({
  providers: [BoardRealtimeGateway],
  exports: [BoardRealtimeGateway],
})
export class BoardRealtimeModule {}

