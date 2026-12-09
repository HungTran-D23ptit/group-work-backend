import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Injectable()
export class AppService {
  private readonly startTime = Date.now();

  constructor(
    @InjectConnection()
    private readonly connection: Connection,
  ) { }

  getStatus() {
    return {
      service: 'analytics-service',
      status: 'ok',
      uptimeSeconds: Math.floor((Date.now() - this.startTime) / 1000),
      timestamp: new Date().toISOString(),
    };
  }

  async getHealth() {
    try {
      const db = this.connection.db;

      if (this.connection.readyState !== 1 || !db) {
        throw new Error('Database is not connected');
      }

      await db.admin().command({ ping: 1 }, { timeoutMS: 3000 });

      return {
        ...this.getStatus(),
        database: {
          status: 'connected',
          name: db.databaseName,
        },
      };
    } catch {
      throw new ServiceUnavailableException({
        ...this.getStatus(),
        status: 'error',
        database: {
          status: 'unavailable',
        },
      });
    }
  }
}