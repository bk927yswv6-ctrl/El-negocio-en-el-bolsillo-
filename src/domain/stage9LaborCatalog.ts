import type { LaborScaleOverride, StoreActivityType } from './types';

// ============================================================
// Stage 9.5 — Argentine Labor Legislation, CCT Catalog & Rules
// Strictly Informational & Planning Tool (Spark $0 Local Catalog)
// ============================================================

export const LABOR_DISCLAIMER_PARAGRAPHS: readonly [string, string, string, string] = [
  'Información orientativa: los importes, conceptos y porcentajes mostrados constituyen una estimación referencial basada en parámetros generales de la normativa laboral argentina y en escalas convencionales o valores cargados manualmente en la aplicación.',
  'Esta herramienta tiene finalidad exclusivamente informativa y de planificación comercial; no sustituye el asesoramiento de un contador público, abogado laboralista ni estudio profesional, y no constituye liquidación oficial de haberes, recibo de sueldo ni dictamen legal.',
  'Las estimaciones presentadas pueden variar según el convenio colectivo aplicable, jurisdicción, actividad real del comercio, acuerdos paritarios posteriores, jornada trabajada, antigüedad, adicionales, encuadramiento o circunstancias particulares de cada vínculo laboral.',
  'Para efectuar liquidaciones formales, presentaciones ante organismos oficiales o tomar decisiones jurídicas sobre contrataciones y desvinculaciones, consultá siempre con un profesional habilitado.',
];

export const LABOR_DISCLAIMER_TEXT = LABOR_DISCLAIMER_PARAGRAPHS.join('\n\n');

export const LABOR_PDF_LEGEND =
  'ESTIMACIÓN ORIENTATIVA — NO CONSTITUYE RECIBO DE SUELDO NI LIQUIDACIÓN LABORAL OFICIAL';

export const OFFICIAL_LABOR_URLS = {
  lct20744: 'https://www.argentina.gob.ar/normativa/nacional/25552/actualizacion',
  ley27802: 'https://www.argentina.gob.ar/normativa/nacional/norma-423680/texto',
  cctFinder: 'https://www.argentina.gob.ar/servicio/consultar-convenios-colectivos-de-trabajo-acuerdos-y-laudos',
  faecys: 'https://www.faecys.org.ar/',
} as const;

export interface NormativeLayerItem {
  id: string;
  layer:
    | 'legislacion_nacional'
    | 'norma_complementaria'
    | 'convenio_colectivo'
    | 'acuerdo_salarial'
    | 'resolucion_homologacion';
  layerLabel: string;
  title: string;
  summary: string;
  effectiveReference: string;
  officialUrl?: string;
}

export const NATIONAL_NORMATIVE_LAYERS: readonly NormativeLayerItem[] = [
  {
    id: 'lct-20744',
    layer: 'legislacion_nacional',
    layerLabel: 'Legislación nacional',
    title: 'Ley de Contrato de Trabajo (LCT 20.744 t.o.)',
    summary:
      'Regula contrato de trabajo, jornada, horas extras (+50% / +100%), jornada nocturna (7h / 21 a 06h), descanso semanal, vacaciones por antigüedad (Art. 150), preaviso (Art. 231/232), integración e indemnización por despido (Art. 245).',
    effectiveReference: 'Vigente con modificatorias acumuladas',
    officialUrl: OFFICIAL_LABOR_URLS.lct20744,
  },
  {
    id: 'ley-27802',
    layer: 'legislacion_nacional',
    layerLabel: 'Legislación nacional',
    title: 'Ley 27.802 — Modernización Laboral (2026)',
    summary:
      'Precisa el cómputo de la MRMNHD del Art. 245 (habituales, excluye SAC, vacaciones y bonos extraordinarios), mantiene tope CCT y piso Vizzoti (67%), habilita Fondo de Cese Laboral / FAL por CCT, fraccionamiento acordado de vacaciones y banco de horas / compensatorios pactados por convenio.',
    effectiveReference: 'Vigente 2026',
    officialUrl: OFFICIAL_LABOR_URLS.ley27802,
  },
  {
    id: 'ley-27073-sac',
    layer: 'norma_complementaria',
    layerLabel: 'Norma complementaria',
    title: 'Ley 27.073 — Sueldo Anual Complementario (SAC)',
    summary:
      'Establece dos cuotas semestrales: 1° cuota hasta el 30 de junio y 2° cuota hasta el 18 de diciembre, equivalente al 50% de la mayor remuneración mensual devengada por todo concepto en el semestre.',
    effectiveReference: 'Vigente',
    officialUrl: OFFICIAL_LABOR_URLS.lct20744,
  },
  {
    id: 'ley-11544-smvm',
    layer: 'norma_complementaria',
    layerLabel: 'Norma complementaria',
    title: 'Ley 11.544 de Jornada y Salario Mínimo Vital y Móvil (SMVM)',
    summary:
      'Límite general de 8h diarias o 48h semanales diurnas, 7h nocturnas (21:00–06:00). Piso mínimo legal irrenunciable (SMVM referencia 2026: $352.400/mes jornada completa cuando no haya mínimo convencional superior).',
    effectiveReference: 'Piso mínimo legal 2026',
    officialUrl: OFFICIAL_LABOR_URLS.cctFinder,
  },
  {
    id: 'aportes-contribuciones',
    layer: 'norma_complementaria',
    layerLabel: 'Norma complementaria',
    title: 'Aportes personales y Contribuciones patronales (Ley 27.541 / Dto. 814/01)',
    summary:
      'Trabajador: Jubilación 11%, PAMI Ley 19.032 3%, Obra Social 3%, más cuota sindical/solidaria CCT según corresponda. Empleador PyME: ~18% SUSS PyME (o 20,4% régimen general), 6% Obra Social, ART estimativa (~2%) y Seguro de Vida Obligatorio.',
    effectiveReference: 'Referencia vigente 2026 (verificar Certificado MiPyME y alícuota ART)',
  },
];

// Reference SMVM floor (Argentina late 2026 reference) when no higher CCT applies
export const SMVM_MONTHLY_REFERENCE_ARS = 352400;

export interface CctAdditionalRule {
  id: string;
  name: string;
  kind: 'remunerative' | 'non_remunerative';
  calculationMode: 'pct_of_basic' | 'pct_per_year_of_basic' | 'fixed_monthly' | 'info_only';
  value: number;
  description: string;
  optionalByDefault?: boolean;
}

export interface CctCategoryScale {
  id: string;
  code: string;
  name: string;
  groupName: string;
  tasksDescription: string;
  basicSalary: number;
  nonRemunerativeFixed: number;
  remunerativeExtraFixed?: number;
  falloDeCajaEligible?: boolean;
  falloDeCajaAmount?: number;
}

export interface CctScaleVersion {
  id: string;
  agreementName: string;
  resolutionOrHomologationNote: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string;   // YYYY-MM-DD
  lastUpdatedIso: string;
  notes: string[];
  categories: CctCategoryScale[];
}

export interface CctDefinition {
  id: string;
  number: string;
  name: string;
  unionOrSignatory: string;
  territorialScope: string;
  coveredActivities: StoreActivityType[];
  activitySummary: string;
  standardWeeklyHours: number;
  defaultMonthlyDivisorHours: number;
  smvmFloorMultiplier?: number;
  additionals: CctAdditionalRule[];
  employeeUnionDeductionPct: number;
  employeeUnionDeductionNote: string;
  fondoCeseLaboralNote?: string;
  hasAgreedBancoDeHorasOption: boolean;
  officialReferenceUrl: string;
  scales: CctScaleVersion[]; // Latest or specific versions
  subsequentAgreements: Array<{
    title: string;
    dateIso: string;
    summary: string;
  }>;
}

export const ARGENTINE_CCT_CATALOG: readonly CctDefinition[] = [
  {
    id: 'cct-130-75',
    number: 'CCT 130/75',
    name: 'Empleados de Comercio',
    unionOrSignatory: 'FAECYS / CAC / CAME / UDECA',
    territorialScope: 'Nacional (República Argentina; verificar adicionales zonales Patagonia/Tierra del Fuego)',
    coveredActivities: ['supermercado', 'almacen', 'kiosco', 'autoservicio', 'indumentaria'],
    activitySummary:
      'Aplica habitualmente a comercios minoristas/mayoristas, supermercados, autoservicios, almacenes, kioscos y tiendas de indumentaria cuya actividad principal sea comercial.',
    standardWeeklyHours: 48,
    defaultMonthlyDivisorHours: 200,
    additionals: [
      {
        id: 'antiguedad-130',
        name: 'Antigüedad (1% por año)',
        kind: 'remunerative',
        calculationMode: 'pct_per_year_of_basic',
        value: 1,
        description: '1% del salario básico por cada año de antigüedad en el empleo.',
      },
      {
        id: 'presentismo-130',
        name: 'Presentismo (Art. 40 — 8,33%)',
        kind: 'remunerative',
        calculationMode: 'pct_of_basic',
        value: 8.3333,
        description: 'Doceava parte (8,33%) de las remuneraciones básicas + antigüedad (condicionado a no superar inasistencias injustificadas).',
      },
      {
        id: 'fallo-caja-130',
        name: 'Fallo de caja (Art. 30)',
        kind: 'remunerative',
        calculationMode: 'fixed_monthly',
        value: 45000,
        description: 'Adicional orientativo anualizado/mensualizado para cajeros que manejan dinero en efectivo (verificar modalidad mensual o trimestral según categoría B/C).',
        optionalByDefault: true,
      },
      {
        id: 'vidriera-130',
        name: 'Armado de vidriera (Art. 23)',
        kind: 'remunerative',
        calculationMode: 'fixed_monthly',
        value: 50000,
        description: 'Adicional mensual para personal que además cumple tareas habituales de armado de vidrieras.',
        optionalByDefault: true,
      },
    ],
    employeeUnionDeductionPct: 2.5,
    employeeUnionDeductionNote:
      'Art. 100 CCT 130/75 (2% SEC + 0,5% FAECYS). Si es afiliado sindical puede adicionarse cuota afiliación (~2%).',
    hasAgreedBancoDeHorasOption: false,
    officialReferenceUrl: OFFICIAL_LABOR_URLS.faecys,
    subsequentAgreements: [
      {
        title: 'Acuerdo Paritario FAECYS Oct–Dic 2026',
        dateIso: '2026-10-01',
        summary:
          'Aumento 5,7% remunerativo en 3 tramos (1,9% Oct, 1,9% Nov, 1,9% Dic) + suma fija no remunerativa de $120.000 (Oct–Nov) con pase gradual al básico ($20.000 en Dic 2026 -> NR $100.000, completando incorporación en mayo 2027) + bono único $25.000 Oct / $25.000 Nov.',
      },
      {
        title: 'Incorporación progresiva suma fija Ene–May 2027',
        dateIso: '2027-01-01',
        summary:
          'Las sumas no remunerativas de $100.000 (Dic 2026) tienen cronograma de incorporación al básico entre enero y mayo de 2027 (verificar escala vigente al mes consultado).',
      },
    ],
    scales: [
      {
        id: 'cct-130-2026-12',
        agreementName: 'Acuerdo FAECYS — Tramo Diciembre 2026',
        resolutionOrHomologationNote: 'Escala paritaria Oct–Dic 2026 (tramo Dic con pase de $20.000 de NR al básico)',
        effectiveFrom: '2026-12-01',
        effectiveTo: '2026-12-31',
        lastUpdatedIso: '2026-12-01',
        notes: [
          'Incluye básico actualizado + tramo Diciembre 2026 y suma fija no remunerativa de $100.000.',
          'Sobre sumas no remunerativas FAECYS se computan aportes de Obra Social (3%) y Art. 100 (2,5%), además de antigüedad y presentismo según cláusula paritaria.',
        ],
        categories: [
          {
            id: '130-maestranza-a',
            code: 'Maestranza A',
            name: 'Maestranza y Servicios — Cat. A',
            groupName: 'Maestranza y Servicios',
            tasksDescription: 'Limpieza, mantenimiento básico, orden general y tareas de maestranza sin manejo de valores.',
            basicSalary: 1276700,
            nonRemunerativeFixed: 100000,
          },
          {
            id: '130-admin-a',
            code: 'Administrativo A',
            name: 'Administrativo — Cat. A (Ayudante)',
            groupName: 'Administrativos',
            tasksDescription: 'Archivo, carga inicial de comprobantes, recepción y tareas administrativas generales.',
            basicSalary: 1290349,
            nonRemunerativeFixed: 100000,
          },
          {
            id: '130-admin-b',
            code: 'Administrativo B',
            name: 'Administrativo — Cat. B (Oficial)',
            groupName: 'Administrativos',
            tasksDescription: 'Facturación, cuentas corrientes, conciliaciones y gestión administrativa con autonomía.',
            basicSalary: 1295742,
            nonRemunerativeFixed: 100000,
          },
          {
            id: '130-cajero-a',
            code: 'Cajero A',
            name: 'Cajero — Categoría A',
            groupName: 'Cajeros',
            tasksDescription: 'Cobro de operaciones comunes en caja POS/registradora, atención al público en línea de cajas.',
            basicSalary: 1296165,
            nonRemunerativeFixed: 100000,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 42000,
          },
          {
            id: '130-cajero-b',
            code: 'Cajero B',
            name: 'Cajero — Categoría B',
            groupName: 'Cajeros',
            tasksDescription: 'Caja con operaciones de cobranzas diversas, valores, transferencias o rendición compleja.',
            basicSalary: 1302449,
            nonRemunerativeFixed: 100000,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 48000,
          },
          {
            id: '130-cajero-c',
            code: 'Cajero C',
            name: 'Cajero — Categoría C (Cajero de entidad / tesoro)',
            groupName: 'Cajeros',
            tasksDescription: 'Cajero principal o responsable de caja central/tesorería del establecimiento.',
            basicSalary: 1310526,
            nonRemunerativeFixed: 100000,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 55000,
          },
          {
            id: '130-vendedor-a',
            code: 'Vendedor A',
            name: 'Vendedor — Categoría A',
            groupName: 'Vendedores',
            tasksDescription: 'Atención de clientes, asesoramiento inicial y venta en salón comercial.',
            basicSalary: 1296165,
            nonRemunerativeFixed: 100000,
          },
          {
            id: '130-vendedor-b',
            code: 'Vendedor B',
            name: 'Vendedor — Categoría B',
            groupName: 'Vendedores',
            tasksDescription: 'Vendedor especializado, manejo de presupuestos o asesoramiento técnico comercial.',
            basicSalary: 1323180,
            nonRemunerativeFixed: 100000,
          },
          {
            id: '130-auxiliar-a',
            code: 'Auxiliar A',
            name: 'Personal Auxiliar — Cat. A (Repositor / Depósito)',
            groupName: 'Personal Auxiliar',
            tasksDescription: 'Reposición de góndolas, empaque, recepción de mercadería y orden de depósito.',
            basicSalary: 1296165,
            nonRemunerativeFixed: 100000,
          },
          {
            id: '130-aux-esp-a',
            code: 'Auxiliar Esp. A',
            name: 'Auxiliar Especializado — Cat. A',
            groupName: 'Auxiliares Especializados',
            tasksDescription: 'Tareas auxiliares con especialización técnica u oficio dentro del comercio.',
            basicSalary: 1307335,
            nonRemunerativeFixed: 100000,
          },
        ],
      },
      {
        id: 'cct-130-2026-11',
        agreementName: 'Acuerdo FAECYS — Tramo Noviembre 2026 (Histórica)',
        resolutionOrHomologationNote: 'Escala anterior (Noviembre 2026: básico + $120.000 NR + $25.000 bono)',
        effectiveFrom: '2026-11-01',
        effectiveTo: '2026-11-30',
        lastUpdatedIso: '2026-11-01',
        notes: ['Escala vencida correspondiente a noviembre 2026, conservada solo para consultas retroactivas.'],
        categories: [
          {
            id: '130-cajero-a',
            code: 'Cajero A',
            name: 'Cajero — Categoría A',
            groupName: 'Cajeros',
            tasksDescription: 'Cobro en línea de cajas.',
            basicSalary: 1251069,
            nonRemunerativeFixed: 145000,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 42000,
          },
          {
            id: '130-vendedor-a',
            code: 'Vendedor A',
            name: 'Vendedor — Categoría A',
            groupName: 'Vendedores',
            tasksDescription: 'Atención y venta en salón.',
            basicSalary: 1251069,
            nonRemunerativeFixed: 145000,
          },
        ],
      },
    ],
  },
  {
    id: 'cct-659-13',
    number: 'CCT 659/13 (ex 108/75)',
    name: 'Empleados de Farmacia (FATFA)',
    unionOrSignatory: 'FATFA / FEFARA / COFA / ADEF',
    territorialScope: 'Nacional (verificar CCT provinciales en CABA/GBA o Córdoba/Santa Fe si corresponde)',
    coveredActivities: ['farmacia'],
    activitySummary:
      'Aplica a establecimientos farmacéuticos habilitados (verificar ámbito territorial CABA/ADEF vs FATFA nacional).',
    standardWeeklyHours: 45,
    defaultMonthlyDivisorHours: 190,
    additionals: [
      {
        id: 'antiguedad-659',
        name: 'Antigüedad escalonada farmacia (~1% a 1,5%/año)',
        kind: 'remunerative',
        calculationMode: 'pct_per_year_of_basic',
        value: 1,
        description: 'Porcentaje por año de antigüedad según escala del convenio farmacéutico.',
      },
      {
        id: 'presentismo-659',
        name: 'Asistencia y puntualidad',
        kind: 'remunerative',
        calculationMode: 'pct_of_basic',
        value: 8.3333,
        description: 'Adicional de asistencia orientativo (verificar cláusula vigente del acuerdo FATFA).',
      },
      {
        id: 'bloqueo-titulo-659',
        name: 'Bloqueo de título / Dirección técnica',
        kind: 'remunerative',
        calculationMode: 'pct_of_basic',
        value: 60,
        description: 'Adicional aplicable únicamente a profesionales farmacéuticos con bloqueo de título.',
        optionalByDefault: true,
      },
    ],
    employeeUnionDeductionPct: 2,
    employeeUnionDeductionNote: 'Aporte sindical / solidario orientativo (2%, verificar CCT jurisdiccional).',
    hasAgreedBancoDeHorasOption: false,
    officialReferenceUrl: OFFICIAL_LABOR_URLS.cctFinder,
    subsequentAgreements: [
      {
        title: 'Acuerdo Salarial FATFA Nov 2026 – Feb 2027',
        dateIso: '2026-11-01',
        summary: 'Escala con ajuste acumulado y sumas vigentes hasta febrero 2027.',
      },
    ],
    scales: [
      {
        id: 'cct-659-2026-12',
        agreementName: 'Acuerdo FATFA — Vigencia Nov 2026 a Feb 2027',
        resolutionOrHomologationNote: 'Escala orientativa FATFA para farmacias',
        effectiveFrom: '2026-11-01',
        effectiveTo: '2027-02-28',
        lastUpdatedIso: '2026-11-15',
        notes: [
          'En CABA y partidos del GBA puede aplicar CCT ADEF/FACCYR según jurisdicción y representación patronal.',
        ],
        categories: [
          {
            id: '659-cadete',
            code: 'Cadete',
            name: 'Cadete / Aprendiz / Maestranza',
            groupName: 'Inicial',
            tasksDescription: 'Reparto, mensajería, orden y apoyo operativo sin dispensa.',
            basicSalary: 1475763,
            nonRemunerativeFixed: 0,
          },
          {
            id: '659-auxiliar',
            code: 'Auxiliar',
            name: 'Auxiliar de Farmacia / Caja / Perfumería',
            groupName: 'Auxiliares',
            tasksDescription: 'Atención de mostrador, caja y perfumería bajo supervisión.',
            basicSalary: 1563007,
            nonRemunerativeFixed: 0,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 45000,
          },
          {
            id: '659-gestion',
            code: 'Gestión Farmacia',
            name: 'Personal con Asignación de Gestión / Obras Sociales',
            groupName: 'Especializados',
            tasksDescription: 'Validación de recetas, obras sociales y control de stock farmacéutico.',
            basicSalary: 2033355,
            nonRemunerativeFixed: 0,
          },
          {
            id: '659-farmaceutico',
            code: 'Farmacéutico',
            name: 'Farmacéutico / Director Técnico',
            groupName: 'Profesional',
            tasksDescription: 'Dispensa profesional y responsabilidad técnica del establecimiento.',
            basicSalary: 2245380,
            nonRemunerativeFixed: 0,
          },
        ],
      },
    ],
  },
  {
    id: 'cct-389-04',
    number: 'CCT 389/04',
    name: 'Gastronómicos y Hoteleros (UTHGRA)',
    unionOrSignatory: 'UTHGRA / FEHGRA',
    territorialScope: 'Nacional (el básico varía según categoría de establecimiento 1 a 4 estrellas/tenedores y zona)',
    coveredActivities: ['gastronomia'],
    activitySummary:
      'Aplica a restaurantes, bares, cafés, rotiserías con despacho y locales gastronómicos.',
    standardWeeklyHours: 48,
    defaultMonthlyDivisorHours: 200,
    additionals: [
      {
        id: 'antiguedad-389',
        name: 'Antigüedad gastronómica (1% inicial / escala)',
        kind: 'remunerative',
        calculationMode: 'pct_per_year_of_basic',
        value: 1,
        description: '1% orientativo por año (verificar tramos de escala CCT 389/04).',
      },
      {
        id: 'asistencia-389',
        name: 'Asistencia perfecta (10%)',
        kind: 'remunerative',
        calculationMode: 'pct_of_basic',
        value: 10,
        description: 'Adicional por asistencia perfecta previsto en convenio gastronómico.',
      },
      {
        id: 'alimentacion-389',
        name: 'Complemento servicio / alimentación',
        kind: 'remunerative',
        calculationMode: 'pct_of_basic',
        value: 10,
        description: 'Complemento referencial cuando no se provee comida en establecimiento.',
        optionalByDefault: true,
      },
    ],
    employeeUnionDeductionPct: 2,
    employeeUnionDeductionNote: 'Contribución solidaria UTHGRA orientativa (2%).',
    hasAgreedBancoDeHorasOption: true,
    officialReferenceUrl: OFFICIAL_LABOR_URLS.cctFinder,
    subsequentAgreements: [
      {
        title: 'Paritaria UTHGRA–FEHGRA 2026',
        dateIso: '2026-10-15',
        summary: 'Básicos conformados según categoría del establecimiento y suma no remunerativa transitoria.',
      },
    ],
    scales: [
      {
        id: 'cct-389-2026-12',
        agreementName: 'UTHGRA–FEHGRA — Referencia Diciembre 2026 (Cat. Establecimiento 1/2)',
        resolutionOrHomologationNote: 'Escala orientativa establecimiento estándar (verificar categoría municipal/provincial)',
        effectiveFrom: '2026-11-01',
        effectiveTo: '2027-01-31',
        lastUpdatedIso: '2026-11-10',
        notes: [
          'UTHGRA diferencia básicos según categoría del local (1 a 4) y convenio CABA (CCT 362/03) o país (CCT 389/04).',
        ],
        categories: [
          {
            id: '389-ayudante',
            code: 'Cat. 1/2 Ayudante',
            name: 'Ayudante de Cocina / Peón / Bachero',
            groupName: 'Cocina y Salón',
            tasksDescription: 'Limpieza de cocina, preparación básica y asistencia operativa.',
            basicSalary: 1070097,
            nonRemunerativeFixed: 95000,
          },
          {
            id: '389-mozo-cajero',
            code: 'Cat. 3/4 Mozo/Adicionista',
            name: 'Mozo / Adicionista / Cajero de Salón',
            groupName: 'Salón y Caja',
            tasksDescription: 'Atención de mesas, barra, adición y cobro en caja gastronómica.',
            basicSalary: 1215000,
            nonRemunerativeFixed: 105000,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 35000,
          },
          {
            id: '389-cocinero',
            code: 'Cat. 5/6 Cocinero',
            name: 'Cocinero / Maestro de Cocina',
            groupName: 'Cocina',
            tasksDescription: 'Elaboración principal de platos y control de despacho de cocina.',
            basicSalary: 1345000,
            nonRemunerativeFixed: 115000,
          },
        ],
      },
    ],
  },
  {
    id: 'cct-272-96',
    number: 'CCT 272/96 · 24/88',
    name: 'Pasteleros, Confiteros, Pizzeros y Heladeros',
    unionOrSignatory: 'FTPSRCHPYA / APPYCE / AFADHYA',
    territorialScope: 'AMBA y ramas nacionales según provincia',
    coveredActivities: ['panaderia', 'heladeria'],
    activitySummary:
      'Aplica a panaderías artesanales, confiterías, heladerías y pizzerías (verificar rama exacta: confitería, heladería o panaderos provinciales).',
    standardWeeklyHours: 48,
    defaultMonthlyDivisorHours: 200,
    additionals: [
      {
        id: 'antiguedad-272',
        name: 'Antigüedad escalonada (~1,5% promedio anual orientativo)',
        kind: 'remunerative',
        calculationMode: 'pct_per_year_of_basic',
        value: 1.5,
        description: 'Escala progresiva por tramos (2% a 25% según años en convenio pasteleros/pizzeros).',
      },
      {
        id: 'presentismo-272',
        name: 'Presentismo / Asistencia (10%)',
        kind: 'remunerative',
        calculationMode: 'pct_of_basic',
        value: 10,
        description: 'Adicional por asistencia y puntualidad cuando se cumplen requisitos.',
      },
    ],
    employeeUnionDeductionPct: 2,
    employeeUnionDeductionNote: 'Aporte solidario sindical orientativo (2%).',
    hasAgreedBancoDeHorasOption: false,
    officialReferenceUrl: OFFICIAL_LABOR_URLS.cctFinder,
    subsequentAgreements: [
      {
        title: 'Acuerdo Rama Pastelería / Heladería / Pizzería 2026',
        dateIso: '2026-11-01',
        summary: 'Actualización trimestral con básicos por jornada de 7h/8h.',
      },
    ],
    scales: [
      {
        id: 'cct-272-2026-12',
        agreementName: 'Rama Pastelería / Pizzería / Heladería — Referencia Dic 2026',
        resolutionOrHomologationNote: 'Escala referencial jornada 8h (verificar rama exacta: heladería 273/96 vs pizzería 24/88)',
        effectiveFrom: '2026-11-01',
        effectiveTo: '2027-01-31',
        lastUpdatedIso: '2026-11-15',
        notes: [
          'En venta de mostrador de panadería/heladería puede existir superposición con Comercio según actividad principal y jurisdicción.',
        ],
        categories: [
          {
            id: '272-dependiente',
            code: 'Dependiente / Caja',
            name: 'Dependiente de Mostrador / Cajero',
            groupName: 'Salón y Despacho',
            tasksDescription: 'Despacho en mostrador, empaque y cobro al público.',
            basicSalary: 1410000,
            nonRemunerativeFixed: 85000,
            falloDeCajaEligible: true,
            falloDeCajaAmount: 38000,
          },
          {
            id: '272-ayudante',
            code: 'Ayudante',
            name: 'Ayudante de Elaboración',
            groupName: 'Producción',
            tasksDescription: 'Asistencia en amasado, horneado o elaboración de helados.',
            basicSalary: 1520000,
            nonRemunerativeFixed: 90000,
          },
          {
            id: '272-oficial',
            code: 'Oficial / Maestro',
            name: 'Oficial / Maestro Pastelero o Pizzero',
            groupName: 'Producción',
            tasksDescription: 'Elaboración completa, conducción de turno de producción y control de calidad.',
            basicSalary: 1985000,
            nonRemunerativeFixed: 110000,
          },
        ],
      },
    ],
  },
  {
    id: 'lct-smvm-base',
    number: 'LCT / SMVM (A confirmar CCT)',
    name: 'Régimen General LCT — Actividad mixta o a encuadrar',
    unionOrSignatory: 'Ley de Contrato de Trabajo 20.744 / Consejo del SMVM',
    territorialScope: 'Nacional (referencia mínima cuando aún no se confirmó el CCT aplicable)',
    coveredActivities: ['otra'],
    activitySummary:
      'Referencia mínima legal (LCT + SMVM) para actividades mixtas, especiales o pendientes de encuadramiento sindical por un contador.',
    standardWeeklyHours: 48,
    defaultMonthlyDivisorHours: 200,
    additionals: [
      {
        id: 'antiguedad-lct',
        name: 'Antigüedad / Adicional pactado (0% base LCT)',
        kind: 'remunerative',
        calculationMode: 'pct_per_year_of_basic',
        value: 0,
        description: 'La LCT no fija porcentaje automático de antigüedad; depende del CCT aplicable o contrato.',
      },
    ],
    employeeUnionDeductionPct: 0,
    employeeUnionDeductionNote: 'Sin retención sindical fija hasta definir convenio colectivo aplicable.',
    hasAgreedBancoDeHorasOption: false,
    officialReferenceUrl: OFFICIAL_LABOR_URLS.lct20744,
    subsequentAgreements: [],
    scales: [
      {
        id: 'lct-smvm-2026',
        agreementName: 'Piso mínimo legal SMVM 2026 (Referencia base)',
        resolutionOrHomologationNote: 'Debe verificarse qué CCT corresponde a la actividad real del establecimiento',
        effectiveFrom: '2026-10-01',
        effectiveTo: '2026-12-31',
        lastUpdatedIso: '2026-10-01',
        notes: [
          'Importante: si la actividad del comercio está alcanzada por CCT 130/75 u otro convenio específico, el básico convencional es obligatorio y supera ampliamente al SMVM.',
        ],
        categories: [
          {
            id: 'lct-base-general',
            code: 'Base LCT / SMVM',
            name: 'Referencia mínima legal (a encuadrar con CCT)',
            groupName: 'General',
            tasksDescription: 'Valor mínimo de referencia legal; reemplazar por categoría real del CCT aplicable.',
            basicSalary: SMVM_MONTHLY_REFERENCE_ARS,
            nonRemunerativeFixed: 0,
          },
        ],
      },
    ],
  },
];

// ============================================================
// Helper Functions: Lookup, Scale Resolution, Activity Mapping
// ============================================================

export function getCctById(cctId: string): CctDefinition | undefined {
  return ARGENTINE_CCT_CATALOG.find((c) => c.id === cctId);
}

export function isScaleExpired(
  scale: Pick<CctScaleVersion, 'effectiveTo'>,
  referenceDateIso: string
): boolean {
  if (!scale.effectiveTo || !/^\d{4}-\d{2}-\d{2}$/.test(scale.effectiveTo)) {
    return true;
  }
  return referenceDateIso > scale.effectiveTo;
}

export function resolveCctScale(
  cct: CctDefinition,
  options?: {
    scaleId?: string;
    referenceDateIso?: string;
    overrides?: LaborScaleOverride[];
  }
): {
  scale: CctScaleVersion;
  isExpired: boolean;
  hasCustomOverride: boolean;
} {
  const refIso = options?.referenceDateIso || new Date().toISOString().slice(0, 10);
  const chosenScale =
    (options?.scaleId ? cct.scales.find((s) => s.id === options.scaleId) : undefined) ??
    cct.scales[0];

  const overrides = (options?.overrides ?? []).filter((o) => o.cctId === cct.id);
  const hasCustomOverride = overrides.length > 0;

  if (!hasCustomOverride) {
    return {
      scale: chosenScale,
      isExpired: isScaleExpired(chosenScale, refIso),
      hasCustomOverride: false,
    };
  }

  let effectiveFrom = chosenScale.effectiveFrom;
  let effectiveTo = chosenScale.effectiveTo;
  const mergedCategories = chosenScale.categories.map((cat) => {
    const match = overrides.find((o) => o.categoryId === cat.id);
    if (!match) return cat;
    if (match.validTo > effectiveTo) {
      effectiveFrom = match.validFrom;
      effectiveTo = match.validTo;
    }
    return {
      ...cat,
      basicSalary: match.basicSalary,
      nonRemunerativeFixed: match.nonRemunerativeFixed,
    };
  });

  const patchedScale: CctScaleVersion = {
    ...chosenScale,
    effectiveFrom,
    effectiveTo,
    categories: mergedCategories,
  };

  return {
    scale: patchedScale,
    isExpired: isScaleExpired(patchedScale, refIso),
    hasCustomOverride: true,
  };
}

export interface ActivityCctRecommendation {
  primaryCctId: string;
  alternativeCctIds: string[];
  suggestedCategoryId: string;
  confidence: 'high' | 'medium' | 'uncertain';
  explanation: string;
  professionalWarning: string;
}

export function recommendCctByStoreActivity(params: {
  activity: StoreActivityType;
  jobTitleHint?: string;
  territoryNote?: string;
}): ActivityCctRecommendation {
  const titleLower = (params.jobTitleHint || '').toLowerCase();
  const isCashierHint = /caj|caja|cobro/.test(titleLower);
  const isSellerHint = /vend|atencion|salon|mostrador/.test(titleLower);
  const isAdminHint = /admin|factur|oficina/.test(titleLower);
  const isStockHint = /repos|deposito|logistica|stock/.test(titleLower);

  switch (params.activity) {
    case 'supermercado':
    case 'almacen':
    case 'kiosco':
    case 'autoservicio':
    case 'indumentaria': {
      const suggestedCategoryId = isCashierHint
        ? '130-cajero-a'
        : isAdminHint
          ? '130-admin-a'
          : isStockHint
            ? '130-auxiliar-a'
            : isSellerHint
              ? '130-vendedor-a'
              : '130-cajero-a';
      return {
        primaryCctId: 'cct-130-75',
        alternativeCctIds: [],
        suggestedCategoryId,
        confidence: 'high',
        explanation:
          'Según la actividad principal comercial del establecimiento, suele corresponder CCT 130/75 (Empleados de Comercio), sujeto a confirmación de encuadramiento y jurisdicción.',
        professionalWarning:
          'Si el comercio tiene elaboración propia significativa (por ejemplo panificación o gastronomía integrada) o convenio provincial específico, confirmá el encuadramiento principal con tu contador.',
      };
    }

    case 'farmacia':
      return {
        primaryCctId: 'cct-659-13',
        alternativeCctIds: ['cct-130-75'],
        suggestedCategoryId: isCashierHint || isSellerHint ? '659-auxiliar' : '659-cadete',
        confidence: 'medium',
        explanation:
          'Para farmacias suele aplicar el convenio sectorial de Farmacia (FATFA CCT 659/13 u otros convenios regionales según provincia/CABA).',
        professionalWarning:
          'En CABA/GBA y algunas provincias rigen convenios propios (ej. ADEF) con escalas diferenciadas; verificá la jurisdicción del local.',
      };

    case 'gastronomia':
      return {
        primaryCctId: 'cct-389-04',
        alternativeCctIds: ['cct-130-75'],
        suggestedCategoryId: isCashierHint || isSellerHint ? '389-mozo-cajero' : '389-ayudante',
        confidence: 'medium',
        explanation:
          'Para gastronomía (bar, café, restaurante) suele corresponder UTHGRA (CCT 389/04 nacional o CCT 362/03 en CABA), según la actividad principal y categoría del local.',
        professionalWarning:
          'Un "cajero" en un local gastronómico NO tributa automáticamente por Comercio CCT 130/75: el convenio depende de la actividad principal del empleador.',
      };

    case 'panaderia':
    case 'heladeria':
      return {
        primaryCctId: 'cct-272-96',
        alternativeCctIds: ['cct-130-75'],
        suggestedCategoryId: '272-dependiente',
        confidence: 'medium',
        explanation:
          'Según haya elaboración propia o sólo despacho minorista, puede aplicar Pasteleros/Heladeros/Pizzeros (CCT 272/96 · 24/88 · 273/96) o Comercio (CCT 130/75).',
        professionalWarning:
          'Si el local elabora artesanalmente o depende de cámara industrial/panadera provincial, confirmá la rama exacta con tu estudio contable.',
      };

    case 'otra':
    default:
      return {
        primaryCctId: 'lct-smvm-base',
        alternativeCctIds: ['cct-130-75', 'cct-389-04'],
        suggestedCategoryId: 'lct-base-general',
        confidence: 'uncertain',
        explanation:
          'Actividad mixta o no especificada: no se debe asumir un convenio únicamente por el nombre del puesto.',
        professionalWarning:
          'Recomendamos confirmar la actividad principal registrada ante AFIP/ARCA, el ámbito territorial y las tareas reales con un profesional laboral o contador antes de definir el salario.',
      };
  }
}

export function searchCctCatalog(params: {
  query?: string;
  activity?: StoreActivityType | 'all';
}): CctDefinition[] {
  const q = (params.query || '').trim().toLowerCase();
  return ARGENTINE_CCT_CATALOG.filter((cct) => {
    if (params.activity && params.activity !== 'all') {
      if (!cct.coveredActivities.includes(params.activity)) {
        return false;
      }
    }
    if (!q) return true;
    const inHeader =
      cct.number.toLowerCase().includes(q) ||
      cct.name.toLowerCase().includes(q) ||
      cct.activitySummary.toLowerCase().includes(q) ||
      cct.unionOrSignatory.toLowerCase().includes(q);
    if (inHeader) return true;
    const latestScale = cct.scales[0];
    return latestScale.categories.some(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.tasksDescription.toLowerCase().includes(q)
    );
  });
}
