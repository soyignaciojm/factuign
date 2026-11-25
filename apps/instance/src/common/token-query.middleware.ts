import { Injectable, NestMiddleware } from '@nestjs/common';

/** Convierte ?token=JWT en header Authorization: Bearer JWT
 *  Permite descargar archivos autenticados abriendo la URL directamente */
@Injectable()
export class TokenQueryMiddleware implements NestMiddleware {
  use(req: any, _res: any, next: () => void) {
    if (req.query?.token && !req.headers.authorization) {
      req.headers.authorization = `Bearer ${req.query.token}`;
    }
    next();
  }
}
