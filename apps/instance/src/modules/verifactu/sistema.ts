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
