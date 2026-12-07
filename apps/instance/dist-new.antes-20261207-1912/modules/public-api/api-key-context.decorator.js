"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CurrentApiKey = void 0;
const common_1 = require("@nestjs/common");
exports.CurrentApiKey = (0, common_1.createParamDecorator)((_, ctx) => {
    return ctx.switchToHttp().getRequest().apiKey;
});
//# sourceMappingURL=api-key-context.decorator.js.map