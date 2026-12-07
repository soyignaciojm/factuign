export declare class ReportPdfService {
    private readonly logger;
    generateExecutiveReport(data: any, tenant: any): Promise<Buffer>;
    private buildHtml;
    private renderPdf;
}
