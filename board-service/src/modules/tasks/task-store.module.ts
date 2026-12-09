import { Module } from '@nestjs/common';
import { KanbanStore } from '../kanban/kanban.store';
import { TaskStore } from './task-store.service';

@Module({ providers: [TaskStore, KanbanStore], exports: [TaskStore, KanbanStore] })
export class TaskStoreModule {}
