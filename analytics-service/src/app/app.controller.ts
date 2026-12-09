import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { AppService } from './app.service';
import { PublicRoute } from '../common/decorators/public.decorator';

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) { }

  @Get()
  @PublicRoute()
  @ApiOperation({ summary: 'Service Root' })
  getRoot() {
    return this.appService.getStatus();
  }

  @Get('health')
  @PublicRoute()
  @ApiOperation({ summary: 'Health check' })
  getHealth() {
    return this.appService.getHealth();
  }
}

