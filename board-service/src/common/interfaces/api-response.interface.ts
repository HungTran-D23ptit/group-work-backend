export interface ApiErrorResponse {
  status: number;
  success: false;
  message: string;
  detail?: unknown;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface Paginated<TItem> {
  items: TItem[];
  meta: PaginationMeta;
}

export type PageRequest = Pick<PaginationMeta, 'page' | 'limit'>;
