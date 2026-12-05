/**
 * Identificación del sistema informático de facturación y de su productor: va en cada registro de
 * facturación (bloque SistemaInformatico) y en la declaración responsable.
 * La versión se sube cada vez que cambia algo de cómo se generan los registros.
 */
export const SISTEMA = {
  /** Productor del programa. Sin NIF español: se identifica con su número fiscal de EE. UU. */
  producer: { name: 'Dream Big 14 LLC', address: '407 Lincoln Road, Suite 708, Miami Beach, FL 33139, Estados Unidos', id: { country: 'US', type: '04', number: '38-4386017' } },
  name: 'OneWay',
  /** IdSistemaInformatico: dos caracteres que distinguen este programa entre los del productor. */
  id: 'OW',
  version: '1.0.0',
  /** Solo funciona como VERI*FACTU (con envío); una instalación lleva la facturación de un único obligado. */
  onlyVerifactu: true,
  multiTaxpayer: false,
  /**
   * Firma de la declaración responsable. Se rellena cuando el productor la suscribe (después de la
   * validación real contra la Agencia Tributaria); hasta entonces el programa la enseña como borrador.
   */
  signedAt: null as string | null,
  signedPlace: null as string | null,
} as const;

/** Bloque del sistema tal como se guarda en cada registro. */
export function sistemaDe(tenantId: string) {
  return {
    producer_name: SISTEMA.producer.name, producer_id: SISTEMA.producer.id,
    name: SISTEMA.name, id: SISTEMA.id, version: SISTEMA.version,
    installation: tenantId.replace(/-/g, '').slice(0, 20).toUpperCase(),
    only_verifactu: SISTEMA.onlyVerifactu, multi_taxpayer: SISTEMA.multiTaxpayer, several_taxpayers: false,
  };
}

/**
 * Declaración responsable del sistema informático de facturación (art. 13 del Reglamento y art. 15
 * de la Orden HAC/1177/2024), con los apartados del modelo publicado por la Agencia Tributaria.
 */
export function declaracionResponsable() {
  const p = SISTEMA.producer;
  return {
    draft: !SISTEMA.signedAt,
    title: 'Declaración responsable del sistema informático de facturación',
    sections: [
      { id: '1.a', label: 'Nombre del sistema informático', text: SISTEMA.name },
      { id: '1.b', label: 'Código identificador del sistema informático', text: SISTEMA.id },
      { id: '1.c', label: 'Identificador completo de la versión', text: SISTEMA.version },
      { id: '1.d', label: 'Componentes, hardware y software, descripción y principales funcionalidades', text:
        'Es únicamente un programa (software), sin hardware propio. Se entrega como servicio: cada cliente tiene su propia instalación, separada de las demás, con su base de datos, y accede a ella con un navegador web.\n'
        + 'Permite preparar presupuestos y facturas, expedirlas, enviarlas al cliente, consultarlas, cobrarlas y rectificarlas o anularlas. Al expedir una factura genera en la misma operación su registro de facturación, lo encadena con el anterior mediante su huella y lo remite a la Agencia Tributaria; incluye en la factura el código QR y la leyenda de factura verificable.' },
      { id: '1.e', label: 'Solo puede funcionar exclusivamente como «VERI*FACTU»', text: SISTEMA.onlyVerifactu ? 'S - Sí' : 'N - No' },
      { id: '1.f', label: 'Permite ser usado por varios obligados tributarios, o por un mismo usuario para la facturación de varios obligados tributarios', text: SISTEMA.multiTaxpayer ? 'S - Sí' : 'N - No. Cada instalación lleva la facturación de un único obligado tributario.' },
      { id: '1.g', label: 'Tipos de firma de los registros cuando no se usa como «VERI*FACTU»', text:
        'No aplica. El sistema solo puede utilizarse en la modalidad «VERI*FACTU»: los registros de facturación no llevan firma electrónica expresa porque se remiten a la Agencia Tributaria autenticados con el certificado electrónico cualificado del obligado tributario.' },
      { id: '1.h', label: 'Razón social de la entidad productora', text: p.name },
      { id: '1.i', label: 'Identificación fiscal de la entidad productora', text: `No dispone de NIF español. Número de identificación fiscal en su país de residencia (Estados Unidos de América): ${p.id.number}` },
      { id: '1.j', label: 'Dirección postal completa de contacto', text: p.address },
      { id: '1.k', label: 'Cumplimiento de la normativa', text:
        'La entidad productora hace constar que este sistema informático, en la versión indicada, cumple con lo dispuesto en el artículo 29.2.j) de la Ley 58/2003, de 17 de diciembre, General Tributaria; en el Reglamento que establece los requisitos que deben adoptar los sistemas y programas informáticos o electrónicos que soporten los procesos de facturación de empresarios y profesionales, y la estandarización de formatos de los registros de facturación, aprobado por el Real Decreto 1007/2023, de 5 de diciembre; en la Orden HAC/1177/2024, de 17 de octubre; y en la sede electrónica de la Agencia Estatal de Administración Tributaria para todo aquello que complete las especificaciones de dicha orden.' },
      { id: '1.l', label: 'Fecha y lugar en que se suscribe', text: SISTEMA.signedAt ? `${SISTEMA.signedAt}. ${SISTEMA.signedPlace ?? ''}`.trim() : 'Pendiente de suscribir.' },
      { id: '2.c', label: 'Cómo cumple las especificaciones técnicas y funcionales', text:
        '- La expedición de la factura y la generación de su registro de facturación se consolidan en una sola transacción de la base de datos: o quedan hechas las dos o ninguna.\n'
        + '- La base de datos impide borrar o modificar los registros de facturación y el contenido de las facturas expedidas, también a quien acceda sin pasar por el programa.\n'
        + '- La huella (SHA-256) de cada registro incluye la del anterior; el programa permite comprobar en cualquier momento la integridad de toda la cadena.\n'
        + '- Los registros se remiten de forma automática y en su orden, respetando el tiempo de espera entre envíos que indica la Agencia Tributaria; si la remisión no es posible se conservan y se reintenta hasta lograrla.\n'
        + '- Un registro rechazado no se altera: se corrige con un nuevo registro de subsanación.' },
    ],
  };
}
