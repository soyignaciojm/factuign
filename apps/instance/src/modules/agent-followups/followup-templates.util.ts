/**
 * Plantillas seed de seguimiento para reactivar leads fríos. Se crean en YCloud con un clic
 * (categoría MARKETING, requieren aprobación de WhatsApp) y el motor solo usa las que estén APPROVED.
 * El placeholder {{1}} es el nombre del cliente.
 */
export interface FollowupTemplateDef {
  name: string;
  label: string;
  language: string;
  category: string;
  bodyText: string;
}

export const FOLLOWUP_TEMPLATES: FollowupTemplateDef[] = [
  {
    name: 'recordatorio_suave',
    label: 'Recordatorio suave',
    language: 'es_ES',
    category: 'MARKETING',
    bodyText: 'Hola {{1}}, ¿pudiste revisar la información que te enviamos? Seguimos a tu disposición para cualquier duda. 😊',
  },
  {
    name: 'reactivacion',
    label: 'Reactivación',
    language: 'es_ES',
    category: 'MARKETING',
    bodyText: 'Hola {{1}}, seguimos por aquí. ¿Te gustaría que retomemos tu consulta? Estaremos encantados de ayudarte.',
  },
  {
    name: 'ultima_oportunidad',
    label: 'Última oportunidad',
    language: 'es_ES',
    category: 'MARKETING',
    bodyText: 'Hola {{1}}, vamos a cerrar tu consulta por ahora. Si sigues interesado, responde a este mensaje y lo retomamos enseguida.',
  },
];

/** Componentes en formato Meta/YCloud para createTemplate. */
export function templateComponents(def: FollowupTemplateDef) {
  return [
    { type: 'BODY', text: def.bodyText, example: { body_text: [['Cliente']] } },
  ];
}
