import { Paginated, PageRequest } from '../interfaces/api-response.interface';

export function resolvePage(
  request: Partial<PageRequest>,
  defaults: PageRequest = { page: 1, limit: 20 },
): PageRequest & { skip: number } {
  const page = request.page && request.page > 0 ? request.page : defaults.page;
  const limit =
    request.limit && request.limit > 0 ? request.limit : defaults.limit;
  return { page, limit, skip: (page - 1) * limit };
}

export function toPage<TSource, TItem>(
  documents: TSource[],
  total: number,
  page: PageRequest,
  map: (document: TSource) => TItem,
): Paginated<TItem> {
  const totalPages = Math.ceil(total / page.limit);
  return {
    items: documents.map(map),
    meta: {
      total,
      page: page.page,
      limit: page.limit,
      totalPages,
      hasNextPage: page.page < totalPages,
      hasPreviousPage: page.page > 1,
    },
  };
}

export function assertDateRange(from?: string, to?: string): boolean {
  return !from || !to || new Date(from) <= new Date(to);
}
