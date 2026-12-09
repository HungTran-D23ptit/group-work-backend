export interface IAuthUserPayload {
    id: string;
    permissions?: string[];
}

export interface IRequestWithUser extends Request {
    user: IAuthUserPayload;
    requestId?: string;
    correlationId?: string;
}
