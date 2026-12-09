export interface IApiBaseResponse {
  status: number;
  success: boolean;
  message: string | string[];
}

export interface IApiResponse<T = unknown> extends IApiBaseResponse {
  data: T;
}

export interface IErrorResponse extends IApiBaseResponse {
  detail?: unknown;
}
