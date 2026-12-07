export declare class StripeConfigDto {
    secret_key?: string;
    publishable_key?: string;
    webhook_secret?: string;
}
export declare class YCloudConfigDto {
    api_key?: string;
    phone_number_id?: string;
}
export declare class SystemeConfigDto {
    webhook_secret?: string;
    api_key?: string;
}
export declare class SmtpConfigDto {
    host?: string;
    port?: number;
    user?: string;
    pass?: string;
    from?: string;
}
