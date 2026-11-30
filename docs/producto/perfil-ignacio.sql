-- Valores con los que la instalación de Ignacio se comporta EXACTAMENTE igual que antes de sacar sus datos del código.
-- Ejecutar después de la migración 032, solo en su instalación.
UPDATE tenants SET business = $json${
  "signer_name": "Ignacio Jiménez",
  "signer_role": "formador en IA y consultor de automatización",
  "show_photo": true,
  "no_teach": "no expliques qué es la IA ni cómo funciona, no enseñes a usar ChatGPT, Claude u otra herramienta",
  "call_cases": [
    {"key": "formacion_empresa", "label": "Formación para el equipo de una empresa", "when": "una empresa que quiere formación para su equipo"},
    {"key": "consultoria_ia", "label": "Consultoría de IA o proyecto a medida", "when": "una empresa o profesional que quiere consultoría de IA o un proyecto a medida (agentes, automatizaciones, CRM…)"},
    {"key": "centro_formacion", "label": "Colaboración con un centro de formación", "when": "un centro de formación o academia que quiere que impartamos formación con ellos"}
  ],
  "phone_call": {"enabled": true, "topics": "el precio, la forma de pago o cuánto puede bonificar por FUNDAE"},
  "pipelines": [
    {"key": "presencial1112", "label": "presencial1112", "tag": "PRESENCIAL112", "when": "Interesado en la formación GRATUITA del 1 de diciembre (sesión gratis presencial)."},
    {"key": "claude", "label": "claude", "tag": "CLAUPRESENCIAL", "when": "Interesado en la formación de Claude del 10 de diciembre (Claude para directivos, de pago)."},
    {"key": "consultoria", "label": "consultoria", "tag": "consultoria", "when": "Interesado en servicios: consultoría, automatización, agentes de IA, desarrollo a medida o cualquier otra cosa."}
  ],
  "default_pipeline": "consultoria"
}$json$::jsonb;
