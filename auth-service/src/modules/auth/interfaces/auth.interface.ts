export interface ITokenResponse {
    accessToken: string;
    refreshToken: string;
}

export interface IAuthPayload {
    id: string;
    permissions?: string[];
    tokenType?: TokenType;
}

export enum TokenType {
    ACCESS_TOKEN = 'AccessToken',
    REFRESH_TOKEN = 'RefreshToken',
}
