import type { TimelineEntry } from "~/session-logic";

export interface AssistantChoiceOption {
  readonly id: string;
  readonly label: string;
  readonly shortTitle: string;
  readonly fullTitle: string;
  readonly truncated: boolean;
  readonly groupId: string;
}

export interface AssistantChoiceGroup {
  readonly id: string;
  readonly title: string | null;
  readonly selectionMode: "single" | "multiple";
  readonly options: ReadonlyArray<AssistantChoiceOption>;
}

export type AssistantChoiceSetKind = "grouped" | "options" | "yes-no";

export interface AssistantChoiceSet {
  readonly kind: AssistantChoiceSetKind;
  readonly groups: ReadonlyArray<AssistantChoiceGroup>;
}

export interface LatestAssistantChoiceMessage {
  readonly id: string;
  readonly text: string;
}

interface SourceLine {
  readonly index: number;
  readonly raw: string;
  readonly inCode: boolean;
}

type ParsedLabelKind =
  | "question-letter"
  | "explicit-letter"
  | "explicit-number"
  | "letter"
  | "alpha-num"
  | "number";

type LineFormat = "heading" | "bullet" | "bold" | "code" | "plain" | "table";

interface ParsedCandidate {
  readonly lineIndex: number;
  readonly indent: number;
  readonly headingLevel: number | null;
  readonly format: LineFormat;
  readonly kind: ParsedLabelKind;
  readonly label: string;
  readonly groupKey: string | null;
  readonly prefix: string | null;
  readonly numericValue: number | null;
  readonly letterCode: number | null;
  readonly shortTitle: string;
  readonly fullTitle: string;
  readonly truncated: boolean;
  readonly explicitGroupTitle?: string | null;
}

const MAX_SHORT_TITLE_LENGTH = 36;
const MAX_FULL_TITLE_LENGTH = 140;
const MAX_LETTER_OPTIONS = 10;
const MAX_EXPLICIT_NUMBER_OPTIONS = 10;
const MAX_NUMBER_OPTIONS = 8;
const MAX_ALPHA_NUM_OPTIONS = 12;
const MAX_QUESTION_GROUPS = 8;
const MAX_GROUP_OPTIONS = 8;
const MAX_TOTAL_GROUPED_OPTIONS = 24;
const MAX_LIST_LINE_GAP = 10;
const MAX_HEADING_LINE_GAP = 28;
const MAX_ALPHA_NUM_LINE_GAP = 14;

const TECHNICAL_ALPHA_PREFIXES = new Set(["H", "P", "Q", "L", "T"]);

const EXPLICIT_KEYWORD =
  "(?:op[c\u00e7][a\u00e3]o|alternativa|proposta|caminho|abordagem|dire[c\u00e7][a\u00e3]o|vers[a\u00e3]o|varia[c\u00e7][a\u00e3]o|imagem|modelo|cen[a\u00e1]rio|ideia|plano|option|choice|alternative|approach|variant|version|proposal|image)";

const EXPLICIT_ONLY_RE = new RegExp(
  `^${EXPLICIT_KEYWORD}\\s+([A-Za-z]|[1-9]\\d?)\\s*([):.]|[\\u2014\\u2013\\u00b7-])?$`,
  "i",
);

const EXPLICIT_WITH_TITLE_RE = new RegExp(
  `^${EXPLICIT_KEYWORD}\\s+([A-Za-z]|[1-9]\\d?)\\b\\s*(?:[):]|\\.(?=\\s|$)|[\\u2014\\u2013\\u00b7]|-(?=\\s|$)|(?=\\())\\s*(.*)$`,
  "i",
);

const QUESTION_LETTER_ONLY_RE = /^([1-9]\d?)([A-H])\s*([):.]|[\u2014\u2013\u00b7-])?$/;
const QUESTION_LETTER_WITH_TITLE_RE =
  /^([1-9]\d?)([A-H])\s*(?:[):]|\.(?=\s|$)|[\u2014\u2013\u00b7]|-(?=\s|$))\s*(.*)$/;

const ALPHA_NUM_ONLY_RE = /^([A-Z])([1-9]\d?)\s*([):.]|[\u2014\u2013\u00b7-])?$/;
const ALPHA_NUM_WITH_TITLE_RE =
  /^([A-Z])([1-9]\d?)\s*(?:[):]|\.(?=\s|$)|[\u2014\u2013\u00b7]|-(?=\s|$))\s*(.*)$/;

const LETTER_ONLY_RE = /^([A-J])\s*([):.]|[\u2014\u2013\u00b7-])?$/;
const LETTER_WITH_TITLE_RE =
  /^(?:([A-J])\s*(?:[):]|\.(?=\s|$)|[\u2014\u2013\u00b7]|-(?=\s|$))|([a-j])\))\s*(.*)$/;

const NUMBER_ONLY_RE = /^([1-9]\d?)\s*([):.]|[\u2014\u2013\u00b7-])?$/;
const NUMBER_WITH_TITLE_RE =
  /^([1-9]\d?)\s*(?:[):]|\.(?=\s|$)|[\u2014\u2013\u00b7]|-(?=\s|$))\s*(.*)$/;

const LEADING_SEP_RE = /^\s*(?:[):]|\.(?=\s|$)|[\u2014\u2013\u00b7]|-(?=\s|$))\s*(.*)$/;
const OPTIONAL_LEADING_SEP_RE = /^\s*(?:[:.\u2014\u2013\u00b7-]\s*)?/;
const BOLD_WRAP_RE = /^(?:\*\*([^*\n]+?)\*\*|__([^_\n]+?)__)(.*)$/;
const CODE_WRAP_RE = /^`([^`\n]+?)`(.*)$/;
const HORIZONTAL_RULE_RE = /^([-*_])(?:\s*\1){2,}$/;
const CHECKLIST_RE = /^[-*+]\s+\[[ xX]\]\s+/;
const TABLE_SEPARATOR_RE = /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/;
const ZERO_INDEX_ALPHA_RE = /^(?:[-*+\u2022]\s+|#{1,6}\s+)?(?:\*\*|__|`)*([A-Z])0\b/;

const CHOICE_INTRO_RE =
  /\b(?:opcoes|opcao|alternativas|alternativa|caminhos|abordagens|propostas|direcoes|variacoes|versoes|modelos|cenarios|ideias|candidatos|candidatas|escolhas|options|alternatives|approaches|proposals|variants|versions|choices|candidates)\b[^.\n]{0,36}[:?]$/i;
const CHOICE_COUNT_INTRO_RE =
  /\b(?:duas|tres|quatro|cinco|seis|\d+)\s+(?:opcoes|alternativas|caminhos|abordagens|propostas|direcoes|variacoes|versoes|modelos|cenarios|ideias|options|alternatives|approaches|variants|versions)\b/i;
const CHOICE_PHRASE_INTRO_RE =
  /\b(?:pode escolher|voce pode ir|temos como|pick one|choose between|choose from|select from|here are [a-z0-9 ]{0,16}options|qual destas|quais destas|qual dessas|quais dessas)\b/i;
const CHOICE_IMAGE_INTRO_RE = /\b(?:imagens|images|geradas|fotos|telas)\b[^.\n]{0,24}[:?]$/i;
const BROKEN_IMAGE_RE =
  /\b(?:quebrad\w*|erro\w*|falh\w*|alterad\w*|removid\w*|deletad\w*|broken|failed|removed)\b/i;

const CHOICE_QUESTION_RE =
  /\b(?:qual|quais|prefere|preferencia|escolh\w*|opcoes|opcao|alternativ\w*|gostou|curtiu|sigo com|seguir com|vamos de|ir de|vou de|aplico qual|faco qual|com qual|em qual|de qual|de quais|qual deles|qual delas|quais deles|quais delas|which|prefer|choose|pick|select|go with|like best|favorite|favourite)\b/i;
const CHOICE_PROMPT_VERB_RE =
  /\b(?:me diz|me diga|diz|diga|escolha|indique|responda com|mande|let me know which|tell me which|pick|choose|select)\b/i;

const REPORT_INTRO_RE =
  /\b(?:o que fiz|o que mudei|o que foi feito|alteracoes|mudancas|resumo|passos|etapas|como testar|como rodar|para testar|para rodar|para reproduzir|causas|motivos|problemas encontrados|erros encontrados|bugs encontrados|achados|findings|validacao|conferido|concluido|proximos passos|checklist|prioridades|what i did|what changed|changes made|summary|steps to|how to test|root causes|next steps)\b/i;

const TABLE_CHOICE_HEADER_RE =
  /^(?:opcoes|opcao|alternativa|proposta|caminho|abordagem|option|choice|alternative|proposal|approach)$/i;
const TABLE_GENERIC_NUM_HEADER_RE =
  /^(?:#|n|no|num|numero|id|item|versao|variacao|imagem|modelo|version|variant|image)$/i;

const YES_NO_PREFIX_STRIP_RE =
  /^(?:e|mas|entao|ai|agora|se quiser|se preferir|se voce quiser|antes de seguir|antes de continuar|por fim|so confirmando|confirmando|resumindo|ou seja|no mais|so uma duvida|and|so|now|if you want|if you'd like|if you would like|before i proceed|before continuing|otherwise)[,:]?\s+/i;

const OPEN_QUESTION_RE =
  /^(?:qual|quais|como|onde|aonde|quando|por que|porque|quanto|quantos|quantas|o que|que tipo|que cor|que nome|quem|de onde|para onde|pra onde|what|which|how|where|when|why|who|whom|whose)\b/i;

const OPEN_EMBEDDED_RE =
  /\b(?:me diga|me diz|tell me|let me know)\s+(?:qual|quais|como|onde|quando|o que|which|what|how|where|when)\b/i;

const INFO_REQUEST_RE =
  /^(?:(?:voce|vc)\s+)?(?:pode|poderia|consegue)\s+(?:me\s+)?(?:mandar|enviar|passar|dizer|falar|explicar|informar|mostrar|colar|compartilhar|descrever|detalhar|listar)\b|^(?:can|could|would)\s+you\s+(?:please\s+)?(?:send|share|paste|tell|explain|show|provide|describe|list)\b/i;

const POLAR_OR_SUFFIX_RE =
  /\b(?:ou nao|ou prefere nao|ou deixo assim|ou paro por aqui|ou melhor nao|ou espera|or not|or leave it|or skip it|or hold off)\?$/i;

const YES_NO_PT_START_RE =
  /^(?:(?:(?:voce|vc)\s+)?(?:quer|deseja|gostaria|prefere|precisa|concorda|confirma|aprova|aceita|topa|acha melhor|acha valido|pode)|posso|devo|vamos|bora|faco|aplico|rodo|executo|sigo|continuo|avanco|mudo|altero|crio|removo|deleto|excluo|apago|commito|abro|envio|mando|publico|corrijo|ajusto|atualizo|instalo|subo|limpo|testo|refatoro|tiro|deixo|mantenho|adiciono|incluo|pulo|ignoro|parto|tento|verifico|checo|investigo|reviso|gero|monto|preparo|inicio|comeco|fecho|mesclo|fazer|aplicar|seguir|continuar|commitar|abrir|rodar|vale a pena|vale|faz sentido|fechado|pode ser|tudo bem|tudo certo|combinado|beleza|ta bom|esta bom|esta ok|ta ok|certo|confere|procede|tem certeza|e pra|e para|seria pra|seria para)\b/i;

const YES_NO_PT_SUFFIX_RE =
  /(?:,\s*(?:certo|ne|ok|pode ser|tudo bem|tudo certo|fechado|combinado|beleza|sim|confere)|\bou nao)\?$/i;

const YES_NO_EN_START_RE =
  /^(?:do you want|would you like|want me to|should i|shall i|can i|may i|could i|ready to|go ahead|proceed|want to|sounds? good|looks? good|does (?:this|that) (?:look|sound|make sense|work)|is (?:this|that) (?:ok|okay|good|fine|right|correct)|ok(?:ay)? to|makes? sense)\b/i;

const YES_NO_EN_SUFFIX_RE = /(?:,\s*(?:right|ok|okay|sounds? good|yes)|\bor not)\?$/i;

const INLINE_GROUP_LINE_RE =
  /^(?:[-*+\u2022]\s+|#{1,6}\s+)?(?:\*\*|__)?(?:(?:rodada|round)\s+\d+\s*[\u00b7\u2014\u2013:-]\s*)?(?:(?:pergunta|item|quest[a\u00e3]o|bloco|grupo|question)\s+)?([1-9]\d?)\s*(?:[\u00b7\u2014\u2013:-]|[.)])\s*([^:\n]{1,42}?)(?:\*\*|__)?\s*:\s*(.+)$/i;

const GROUP_HEADER_RE =
  /^(?:[-*+\u2022]\s+|#{1,6}\s+)?(?:\*\*|__)?(?:(?:rodada|round)\s+\d+\s*[\u00b7\u2014\u2013:-]\s*)?(?:(?:pergunta|item|quest[a\u00e3]o|bloco|grupo|etapa|question)\s+)?([1-9]\d?)\s*(?:[\u00b7\u2014\u2013:-]|[.)])\s*(.+)$/i;

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function stripCodeFences(rawText: string): SourceLine[] {
  const rawLines = rawText.split(/\r?\n/);
  const result: SourceLine[] = [];
  let activeFence: { readonly char: string; readonly length: number } | null = null;
  for (let index = 0; index < rawLines.length; index++) {
    const raw = rawLines[index] ?? "";
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(raw);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? "";
      const trailing = fenceMatch[2] ?? "";
      const char = marker[0] ?? "`";
      if (activeFence === null) {
        activeFence = { char, length: marker.length };
        result.push({ index, raw, inCode: true });
        continue;
      }
      if (
        char === activeFence.char &&
        marker.length >= activeFence.length &&
        /^\s*$/.test(trailing)
      ) {
        activeFence = null;
        result.push({ index, raw, inCode: true });
        continue;
      }
    }
    result.push({ index, raw, inCode: activeFence !== null });
  }
  return result;
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(?<!\w)__([^_\n]+)__(?!\w)/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, "$1")
    .replace(/~~([^~\n]+)~~/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function trimEdgePunctuation(value: string): string {
  let result = value.trim();
  result = result.replace(/^[\s:.\u2014\u2013\u00b7\-;|/]+/, "");
  result = result.replace(/[\s:;\u2014\u2013\u00b7\-,|/]+$/, "");
  if (result.endsWith(".") && !result.endsWith("...")) {
    result = result.slice(0, -1).trimEnd();
  }
  if (result.startsWith("(") && result.endsWith(")")) {
    const inner = result.slice(1, -1).trim();
    if (inner.length > 0 && !inner.includes("(") && !inner.includes(")")) {
      result = inner;
    }
  }
  return result.trim();
}

function truncateAtWord(
  value: string,
  maxLength: number,
): { readonly text: string; readonly truncated: boolean } {
  if (value.length <= maxLength) {
    return { text: value, truncated: false };
  }
  const slice = value.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLength * 0.5) ? slice.slice(0, lastSpace) : slice;
  return { text: `${cut.replace(/[\s,:;.\u2014\u2013\u00b7-]+$/, "")}\u2026`, truncated: true };
}

function buildTitleFields(
  boldTitle: string | null,
  rawRest: string,
  preferFullHeading: boolean,
): { readonly shortTitle: string; readonly fullTitle: string; readonly truncated: boolean } {
  const cleanedBold = boldTitle ? trimEdgePunctuation(stripInlineMarkdown(boldTitle)) : "";
  const trimmedRest = rawRest.trim();
  let leadingBoldFromRest = "";
  let remainderAfterBold = trimmedRest;

  if (!cleanedBold) {
    const restBold = BOLD_WRAP_RE.exec(trimmedRest);
    if (restBold) {
      const candidate = trimEdgePunctuation(stripInlineMarkdown(restBold[1] ?? restBold[2] ?? ""));
      const trailing = restBold[3] ?? "";
      if (
        candidate.length >= 2 &&
        (trailing.trim() === "" || /^\s*(?:[:.\u2014\u2013\u00b7(,-])/.test(trailing))
      ) {
        leadingBoldFromRest = candidate;
        remainderAfterBold = trailing.replace(OPTIONAL_LEADING_SEP_RE, "").trim();
      }
    }
  }

  const cleanedRest = trimEdgePunctuation(stripInlineMarkdown(trimmedRest));
  const combinedFull = cleanedBold
    ? cleanedRest
      ? `${cleanedBold}: ${cleanedRest}`
      : cleanedBold
    : cleanedRest;
  const fullTitle = truncateAtWord(combinedFull, MAX_FULL_TITLE_LENGTH).text;

  let baseTitle = cleanedBold || leadingBoldFromRest;
  if (!baseTitle) {
    if (preferFullHeading) {
      baseTitle = cleanedRest;
    } else {
      const sepMatch = /\s+(?:\u2014|\u2013|\u00b7|-)\s+|:\s+|\.\s+/.exec(cleanedRest);
      if (sepMatch && sepMatch.index >= 2 && sepMatch.index <= 52) {
        baseTitle = trimEdgePunctuation(cleanedRest.slice(0, sepMatch.index));
      } else {
        baseTitle = cleanedRest;
      }
    }
  }

  if (!baseTitle && remainderAfterBold) {
    baseTitle = trimEdgePunctuation(stripInlineMarkdown(remainderAfterBold));
  }

  const shortened = truncateAtWord(baseTitle, MAX_SHORT_TITLE_LENGTH);
  const truncated =
    shortened.truncated ||
    (fullTitle.length > shortened.text.length + 2 && shortened.text.length > 0);
  return {
    shortTitle: shortened.text,
    fullTitle,
    truncated,
  };
}

interface RawLabelMatch {
  readonly kind: ParsedLabelKind;
  readonly label: string;
  readonly groupKey: string | null;
  readonly prefix: string | null;
  readonly numericValue: number | null;
  readonly letterCode: number | null;
  readonly hasDelimiter: boolean;
  readonly remainder: string;
}

function matchLabelOnly(text: string): RawLabelMatch | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const explicit = EXPLICIT_ONLY_RE.exec(trimmed);
  if (explicit) {
    const token = explicit[1] ?? "";
    const delim = Boolean(explicit[2]);
    if (/^[A-Za-z]$/.test(token)) {
      const upper = token.toUpperCase();
      const code = upper.charCodeAt(0);
      if (code >= 65 && code <= 74) {
        return {
          kind: "explicit-letter",
          label: upper,
          groupKey: null,
          prefix: null,
          numericValue: null,
          letterCode: code,
          hasDelimiter: delim,
          remainder: "",
        };
      }
      return null;
    }
    const num = Number(token);
    if (num >= 1 && num <= MAX_EXPLICIT_NUMBER_OPTIONS) {
      return {
        kind: "explicit-number",
        label: String(num),
        groupKey: null,
        prefix: null,
        numericValue: num,
        letterCode: null,
        hasDelimiter: delim,
        remainder: "",
      };
    }
    return null;
  }

  const qLetter = QUESTION_LETTER_ONLY_RE.exec(trimmed);
  if (qLetter) {
    const num = Number(qLetter[1]);
    const letter = qLetter[2] ?? "";
    if (num >= 1 && num <= 12) {
      return {
        kind: "question-letter",
        label: `${num}${letter}`,
        groupKey: String(num),
        prefix: null,
        numericValue: num,
        letterCode: letter.charCodeAt(0),
        hasDelimiter: Boolean(qLetter[3]),
        remainder: "",
      };
    }
    return null;
  }

  const alphaNum = ALPHA_NUM_ONLY_RE.exec(trimmed);
  if (alphaNum) {
    const prefix = alphaNum[1] ?? "";
    const num = Number(alphaNum[2]);
    if (num >= 1 && num <= 12) {
      return {
        kind: "alpha-num",
        label: `${prefix}${num}`,
        groupKey: null,
        prefix,
        numericValue: num,
        letterCode: null,
        hasDelimiter: Boolean(alphaNum[3]),
        remainder: "",
      };
    }
    return null;
  }

  const letter = LETTER_ONLY_RE.exec(trimmed);
  if (letter) {
    const upper = letter[1] ?? "";
    return {
      kind: "letter",
      label: upper,
      groupKey: null,
      prefix: null,
      numericValue: null,
      letterCode: upper.charCodeAt(0),
      hasDelimiter: Boolean(letter[2]),
      remainder: "",
    };
  }

  const numMatch = NUMBER_ONLY_RE.exec(trimmed);
  if (numMatch) {
    const num = Number(numMatch[1]);
    if (num >= 1 && num <= MAX_NUMBER_OPTIONS) {
      return {
        kind: "number",
        label: String(num),
        groupKey: null,
        prefix: null,
        numericValue: num,
        letterCode: null,
        hasDelimiter: Boolean(numMatch[2]),
        remainder: "",
      };
    }
  }

  return null;
}

function matchLabelWithTitle(text: string): RawLabelMatch | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const explicit = EXPLICIT_WITH_TITLE_RE.exec(trimmed);
  if (explicit) {
    const token = explicit[1] ?? "";
    const remainder = explicit[2] ?? "";
    if (/^[A-Za-z]$/.test(token)) {
      const upper = token.toUpperCase();
      const code = upper.charCodeAt(0);
      if (code >= 65 && code <= 74) {
        return {
          kind: "explicit-letter",
          label: upper,
          groupKey: null,
          prefix: null,
          numericValue: null,
          letterCode: code,
          hasDelimiter: true,
          remainder,
        };
      }
      return null;
    }
    const num = Number(token);
    if (num >= 1 && num <= MAX_EXPLICIT_NUMBER_OPTIONS) {
      return {
        kind: "explicit-number",
        label: String(num),
        groupKey: null,
        prefix: null,
        numericValue: num,
        letterCode: null,
        hasDelimiter: true,
        remainder,
      };
    }
    return null;
  }

  const qLetter = QUESTION_LETTER_WITH_TITLE_RE.exec(trimmed);
  if (qLetter) {
    const num = Number(qLetter[1]);
    const letter = qLetter[2] ?? "";
    if (num >= 1 && num <= 12) {
      return {
        kind: "question-letter",
        label: `${num}${letter}`,
        groupKey: String(num),
        prefix: null,
        numericValue: num,
        letterCode: letter.charCodeAt(0),
        hasDelimiter: true,
        remainder: qLetter[3] ?? "",
      };
    }
    return null;
  }

  const alphaNum = ALPHA_NUM_WITH_TITLE_RE.exec(trimmed);
  if (alphaNum) {
    const prefix = alphaNum[1] ?? "";
    const num = Number(alphaNum[2]);
    if (num >= 1 && num <= 12) {
      return {
        kind: "alpha-num",
        label: `${prefix}${num}`,
        groupKey: null,
        prefix,
        numericValue: num,
        letterCode: null,
        hasDelimiter: true,
        remainder: alphaNum[3] ?? "",
      };
    }
    return null;
  }

  const letter = LETTER_WITH_TITLE_RE.exec(trimmed);
  if (letter) {
    const upper = (letter[1] ?? letter[2] ?? "").toUpperCase();
    return {
      kind: "letter",
      label: upper,
      groupKey: null,
      prefix: null,
      numericValue: null,
      letterCode: upper.charCodeAt(0),
      hasDelimiter: true,
      remainder: letter[3] ?? "",
    };
  }

  const numMatch = NUMBER_WITH_TITLE_RE.exec(trimmed);
  if (numMatch) {
    const num = Number(numMatch[1]);
    if (num >= 1 && num <= MAX_NUMBER_OPTIONS) {
      return {
        kind: "number",
        label: String(num),
        groupKey: null,
        prefix: null,
        numericValue: num,
        letterCode: null,
        hasDelimiter: true,
        remainder: numMatch[2] ?? "",
      };
    }
  }

  return null;
}

function parseLabeledLine(line: SourceLine): ParsedCandidate | null {
  if (line.inCode) return null;
  const raw = line.raw;
  const indentMatch = /^(\s*)/.exec(raw);
  const indent = (indentMatch?.[1] ?? "").replace(/\t/g, "  ").length;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith(">") || trimmed.startsWith("|")) return null;
  if (HORIZONTAL_RULE_RE.test(trimmed) || CHECKLIST_RE.test(trimmed)) return null;

  let isHeading = false;
  let headingLevel: number | null = null;
  let isBullet = false;
  let body = trimmed;

  const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
  if (headingMatch) {
    isHeading = true;
    headingLevel = (headingMatch[1] ?? "").length;
    body = (headingMatch[2] ?? "").replace(/\s+#+\s*$/, "").trim();
  } else {
    const bulletMatch = /^(?:[-*+\u2022])\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      isBullet = true;
      body = (bulletMatch[1] ?? "").trim();
    }
  }

  const baseFormat: LineFormat = isHeading ? "heading" : isBullet ? "bullet" : "plain";

  const boldMatch = BOLD_WRAP_RE.exec(body);
  if (boldMatch) {
    const inner = (boldMatch[1] ?? boldMatch[2] ?? "").trim();
    const after = boldMatch[3] ?? "";
    const only = matchLabelOnly(inner);
    if (only) {
      if (only.hasDelimiter) {
        const rest = after.replace(OPTIONAL_LEADING_SEP_RE, "");
        const title = buildTitleFields(null, rest, isHeading);
        return {
          lineIndex: line.index,
          indent,
          headingLevel,
          format: baseFormat === "plain" ? "bold" : baseFormat,
          kind: only.kind,
          label: only.label,
          groupKey: only.groupKey,
          prefix: only.prefix,
          numericValue: only.numericValue,
          letterCode: only.letterCode,
          ...title,
        };
      }
      const sep = LEADING_SEP_RE.exec(after);
      if (sep) {
        const title = buildTitleFields(null, sep[1] ?? "", isHeading);
        return {
          lineIndex: line.index,
          indent,
          headingLevel,
          format: baseFormat === "plain" ? "bold" : baseFormat,
          kind: only.kind,
          label: only.label,
          groupKey: only.groupKey,
          prefix: only.prefix,
          numericValue: only.numericValue,
          letterCode: only.letterCode,
          ...title,
        };
      }
      const allowsBareSpace =
        only.kind === "question-letter" ||
        only.kind === "explicit-letter" ||
        only.kind === "explicit-number" ||
        (only.kind === "alpha-num" && (isBullet || isHeading));
      if (
        (after.trim() === "" &&
          (isHeading || only.kind === "explicit-letter" || only.kind === "explicit-number")) ||
        (allowsBareSpace && (isBullet || isHeading) && /^\s+\S/.test(after))
      ) {
        const title = buildTitleFields(null, after.trim(), isHeading);
        return {
          lineIndex: line.index,
          indent,
          headingLevel,
          format: baseFormat === "plain" ? "bold" : baseFormat,
          kind: only.kind,
          label: only.label,
          groupKey: only.groupKey,
          prefix: only.prefix,
          numericValue: only.numericValue,
          letterCode: only.letterCode,
          ...title,
        };
      }
    }

    const withTitle = matchLabelWithTitle(inner);
    if (withTitle) {
      const rest = after.replace(OPTIONAL_LEADING_SEP_RE, "");
      const title = buildTitleFields(withTitle.remainder, rest, isHeading);
      return {
        lineIndex: line.index,
        indent,
        headingLevel,
        format: baseFormat === "plain" ? "bold" : baseFormat,
        kind: withTitle.kind,
        label: withTitle.label,
        groupKey: withTitle.groupKey,
        prefix: withTitle.prefix,
        numericValue: withTitle.numericValue,
        letterCode: withTitle.letterCode,
        ...title,
      };
    }
  }

  const codeMatch = CODE_WRAP_RE.exec(body);
  if (codeMatch) {
    const inner = (codeMatch[1] ?? "").trim();
    const after = codeMatch[2] ?? "";
    const only = matchLabelOnly(inner);
    if (only) {
      const sep = LEADING_SEP_RE.exec(after);
      if (sep) {
        const title = buildTitleFields(null, sep[1] ?? "", isHeading);
        return {
          lineIndex: line.index,
          indent,
          headingLevel,
          format: baseFormat === "plain" ? "code" : baseFormat,
          kind: only.kind,
          label: only.label,
          groupKey: only.groupKey,
          prefix: only.prefix,
          numericValue: only.numericValue,
          letterCode: only.letterCode,
          ...title,
        };
      }
      if (
        (isBullet || isHeading) &&
        (only.kind === "question-letter" || only.kind === "alpha-num") &&
        /^\s+\S/.test(after)
      ) {
        const title = buildTitleFields(null, after.trim(), isHeading);
        return {
          lineIndex: line.index,
          indent,
          headingLevel,
          format: baseFormat === "plain" ? "code" : baseFormat,
          kind: only.kind,
          label: only.label,
          groupKey: only.groupKey,
          prefix: only.prefix,
          numericValue: only.numericValue,
          letterCode: only.letterCode,
          ...title,
        };
      }
    }
  }

  const plainWithTitle = matchLabelWithTitle(body);
  if (plainWithTitle) {
    const title = buildTitleFields(null, plainWithTitle.remainder, isHeading);
    return {
      lineIndex: line.index,
      indent,
      headingLevel,
      format: baseFormat,
      kind: plainWithTitle.kind,
      label: plainWithTitle.label,
      groupKey: plainWithTitle.groupKey,
      prefix: plainWithTitle.prefix,
      numericValue: plainWithTitle.numericValue,
      letterCode: plainWithTitle.letterCode,
      ...title,
    };
  }

  if (isHeading) {
    const headingOnly = matchLabelOnly(body);
    if (
      headingOnly &&
      (headingOnly.kind === "explicit-letter" ||
        headingOnly.kind === "explicit-number" ||
        headingOnly.kind === "question-letter" ||
        headingOnly.kind === "alpha-num")
    ) {
      return {
        lineIndex: line.index,
        indent,
        headingLevel,
        format: "heading",
        kind: headingOnly.kind,
        label: headingOnly.label,
        groupKey: headingOnly.groupKey,
        prefix: headingOnly.prefix,
        numericValue: headingOnly.numericValue,
        letterCode: headingOnly.letterCode,
        shortTitle: "",
        fullTitle: "",
        truncated: false,
      };
    }
  }

  return null;
}

function parseInlineQuestionGroupLine(line: SourceLine): ParsedCandidate[] {
  if (line.inCode) return [];
  const trimmed = line.raw.trim();
  if (!trimmed || trimmed.startsWith(">") || trimmed.startsWith("|")) return [];
  const groupMatch = INLINE_GROUP_LINE_RE.exec(trimmed);
  if (!groupMatch) return [];
  const num = Number(groupMatch[1]);
  if (num < 1 || num > 12) return [];
  const rawGroupName = trimEdgePunctuation(stripInlineMarkdown(groupMatch[2] ?? ""));
  if (!rawGroupName || /^\d/.test(rawGroupName)) return [];
  const rest = groupMatch[3] ?? "";
  const tokenRe = new RegExp(`(?:\\*\\*|__|\`)?\\b${num}([A-H])\\b(?:\\*\\*|__|\`)?`, "g");
  const matches: Array<{ readonly letter: string; readonly start: number; readonly end: number }> =
    [];
  for (let hit = tokenRe.exec(rest); hit !== null; hit = tokenRe.exec(rest)) {
    matches.push({
      letter: hit[1] ?? "",
      start: hit.index,
      end: hit.index + hit[0].length,
    });
  }
  if (matches.length < 2 || matches.length > MAX_GROUP_OPTIONS) return [];
  for (let i = 0; i < matches.length; i++) {
    if ((matches[i]?.letter.charCodeAt(0) ?? 0) !== 65 + i) return [];
  }
  const groupTitle = `${num} \u00b7 ${truncateAtWord(rawGroupName, 28).text}`;
  const candidates: ParsedCandidate[] = [];
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    if (!current) continue;
    const nextStart = matches[i + 1]?.start ?? rest.length;
    let slice = rest.slice(current.end, nextStart);
    slice = slice.replace(/^\s*(?:[):.]|[\u2014\u2013\u00b7-])\s*/, "");
    slice = slice.replace(/\s*(?:[/|;\u00b7,]|\bou\b|\bor\b|\bvs\.?\b)\s*$/i, "");
    const title = buildTitleFields(null, slice, false);
    candidates.push({
      lineIndex: line.index,
      indent: 0,
      headingLevel: null,
      format: "bullet",
      kind: "question-letter",
      label: `${num}${current.letter}`,
      groupKey: String(num),
      prefix: null,
      numericValue: num,
      letterCode: current.letter.charCodeAt(0),
      explicitGroupTitle: groupTitle,
      ...title,
    });
  }
  return candidates;
}

function splitTableRow(raw: string): string[] {
  const trimmed = raw.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

interface ParsedTableBlock {
  readonly startLine: number;
  readonly endLine: number;
  readonly headerFirstCell: string;
  readonly candidates: ReadonlyArray<ParsedCandidate>;
}

function parseMarkdownTables(lines: ReadonlyArray<SourceLine>): ParsedTableBlock[] {
  const blocks: ParsedTableBlock[] = [];
  let i = 0;
  while (i + 2 < lines.length) {
    const headerLine = lines[i];
    const sepLine = lines[i + 1];
    if (
      !headerLine ||
      !sepLine ||
      headerLine.inCode ||
      sepLine.inCode ||
      !headerLine.raw.includes("|") ||
      !TABLE_SEPARATOR_RE.test(sepLine.raw.trim())
    ) {
      i += 1;
      continue;
    }
    const headerCells = splitTableRow(headerLine.raw);
    const firstHeader = normalizeForMatch(
      trimEdgePunctuation(stripInlineMarkdown(headerCells[0] ?? "")),
    );
    const candidates: ParsedCandidate[] = [];
    let endLine = i + 1;
    let valid = true;
    for (let r = i + 2; r < lines.length; r++) {
      const rowLine = lines[r];
      if (!rowLine || rowLine.inCode || !rowLine.raw.includes("|")) break;
      const cells = splitTableRow(rowLine.raw);
      if (cells.length < 2) break;
      endLine = r;
      if (candidates.length >= MAX_ALPHA_NUM_OPTIONS) {
        valid = false;
        continue;
      }
      const firstCellClean = trimEdgePunctuation(stripInlineMarkdown(cells[0] ?? ""));
      const labelMatch = matchLabelOnly(firstCellClean);
      if (!labelMatch) {
        valid = false;
        continue;
      }
      const title = buildTitleFields(null, cells[1] ?? "", false);
      candidates.push({
        lineIndex: rowLine.index,
        indent: 0,
        headingLevel: null,
        format: "table",
        kind: labelMatch.kind,
        label: labelMatch.label,
        groupKey: labelMatch.groupKey,
        prefix: labelMatch.prefix,
        numericValue: labelMatch.numericValue,
        letterCode: labelMatch.letterCode,
        ...title,
      });
    }
    if (valid && candidates.length >= 2) {
      blocks.push({
        startLine: headerLine.index,
        endLine,
        headerFirstCell: firstHeader,
        candidates,
      });
    }
    i = endLine + 1;
  }
  return blocks;
}

function collectNonEmptyBefore(
  lines: ReadonlyArray<SourceLine>,
  beforeIndex: number,
  limit: number,
): string[] {
  const result: string[] = [];
  for (let i = beforeIndex - 1; i >= 0 && result.length < limit; i--) {
    const line = lines[i];
    if (!line || line.inCode) continue;
    const cleaned = stripInlineMarkdown(line.raw.replace(/^#{1,6}\s+/, "")).trim();
    if (!cleaned || HORIZONTAL_RULE_RE.test(cleaned)) continue;
    result.push(cleaned);
  }
  return result;
}

function collectNonEmptyAfter(lines: ReadonlyArray<SourceLine>, afterIndex: number): string[] {
  const result: string[] = [];
  for (let i = afterIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.inCode) continue;
    const cleaned = stripInlineMarkdown(line.raw.replace(/^#{1,6}\s+/, "")).trim();
    if (!cleaned || HORIZONTAL_RULE_RE.test(cleaned)) continue;
    result.push(cleaned);
  }
  return result;
}

function hasIntroChoiceCue(lines: ReadonlyArray<SourceLine>, startIndex: number): boolean {
  const prev = collectNonEmptyBefore(lines, startIndex, 3);
  for (const text of prev) {
    const normalized = normalizeForMatch(text);
    if (
      CHOICE_INTRO_RE.test(normalized) ||
      CHOICE_COUNT_INTRO_RE.test(normalized) ||
      CHOICE_PHRASE_INTRO_RE.test(normalized)
    ) {
      return true;
    }
    if (CHOICE_IMAGE_INTRO_RE.test(normalized) && !BROKEN_IMAGE_RE.test(normalized)) {
      return true;
    }
  }
  return false;
}

function hasIntroReportCue(lines: ReadonlyArray<SourceLine>, startIndex: number): boolean {
  const prev = collectNonEmptyBefore(lines, startIndex, 2);
  const nearest = prev[0];
  if (!nearest) return false;
  return REPORT_INTRO_RE.test(normalizeForMatch(nearest));
}

function hasTrailingChoiceCue(lines: ReadonlyArray<SourceLine>, endIndex: number): boolean {
  const after = collectNonEmptyAfter(lines, endIndex);
  if (after.length === 0) return false;
  const tail = after.slice(-6).join(" ");
  const normalized = normalizeForMatch(tail);
  if (!CHOICE_QUESTION_RE.test(normalized)) return false;
  return tail.includes("?") || CHOICE_PROMPT_VERB_RE.test(normalized);
}

function hasAnyHeadingBetween(
  lines: ReadonlyArray<SourceLine>,
  fromIndex: number,
  toIndex: number,
  maxLevel: number | null,
): boolean {
  for (let i = fromIndex + 1; i < toIndex; i++) {
    const line = lines[i];
    if (!line || line.inCode) continue;
    const match = /^(#{1,6})\s+/.exec(line.raw.trim());
    if (!match) continue;
    const level = (match[1] ?? "").length;
    if (maxLevel === null || level < maxLevel) return true;
  }
  return false;
}

function findGroupHeaderTitle(
  lines: ReadonlyArray<SourceLine>,
  firstOptionLine: number,
  groupNum: string,
): string | null {
  let scanned = 0;
  for (let i = firstOptionLine - 1; i >= 0 && scanned < 3; i--) {
    const line = lines[i];
    if (!line || line.inCode) continue;
    const trimmed = line.raw.trim();
    if (!trimmed || HORIZONTAL_RULE_RE.test(trimmed)) continue;
    scanned += 1;
    const match = GROUP_HEADER_RE.exec(trimmed);
    if (!match || match[1] !== groupNum) continue;
    const cleaned = trimEdgePunctuation(stripInlineMarkdown(match[2] ?? ""));
    if (!cleaned || new RegExp(`^${groupNum}[A-H]\\b`).test(cleaned)) continue;
    return `${groupNum} \u00b7 ${truncateAtWord(cleaned, 28).text}`;
  }
  return null;
}

function toChoiceOption(candidate: ParsedCandidate, groupId: string): AssistantChoiceOption {
  return {
    id: `${groupId}:${candidate.label}`,
    label: candidate.label,
    shortTitle: candidate.shortTitle,
    fullTitle: candidate.fullTitle,
    truncated: candidate.truncated,
    groupId,
  };
}

function buildQuestionLetterSet(
  lines: ReadonlyArray<SourceLine>,
  lineCandidates: ReadonlyArray<ParsedCandidate>,
  inlineCandidates: ReadonlyArray<ParsedCandidate>,
  tables: ReadonlyArray<ParsedTableBlock>,
): AssistantChoiceSet | null {
  const fromLines = lineCandidates.filter((item) => item.kind === "question-letter");
  const merged = [...fromLines, ...inlineCandidates].sort((a, b) => a.lineIndex - b.lineIndex);

  const tableQuestionSets = tables
    .filter((table) => table.candidates.every((item) => item.kind === "question-letter"))
    .map((table) => table.candidates);

  const sources: Array<ReadonlyArray<ParsedCandidate>> = [];
  if (merged.length >= 2) sources.push(merged);
  for (const tableItems of tableQuestionSets) sources.push(tableItems);
  if (sources.length === 0) return null;

  let bestSet: AssistantChoiceSet | null = null;
  let bestEndLine = -1;

  for (const source of sources) {
    const runs: ParsedCandidate[][] = [];
    let current: ParsedCandidate[] = [];
    let seenLabels = new Set<string>();
    for (const item of source) {
      const prev = current[current.length - 1];
      const tooFar = prev !== undefined && item.lineIndex - prev.lineIndex > MAX_HEADING_LINE_GAP;
      if (seenLabels.has(item.label) || tooFar) {
        if (current.length >= 2) runs.push(current);
        current = [];
        seenLabels = new Set<string>();
      }
      current.push(item);
      seenLabels.add(item.label);
    }
    if (current.length >= 2) runs.push(current);

    for (let r = runs.length - 1; r >= 0; r--) {
      const run = runs[r];
      if (!run) continue;
      const byGroup = new Map<string, ParsedCandidate[]>();
      for (const item of run) {
        const key = item.groupKey ?? "";
        if (!key) continue;
        const list = byGroup.get(key) ?? [];
        list.push(item);
        byGroup.set(key, list);
      }
      if (byGroup.size === 0 || byGroup.size > MAX_QUESTION_GROUPS) continue;

      const groups: AssistantChoiceGroup[] = [];
      let totalOptions = 0;
      let allValid = true;
      for (const [groupKey, items] of byGroup) {
        if (items.length < 2 || items.length > MAX_GROUP_OPTIONS) {
          allValid = false;
          break;
        }
        for (let i = 0; i < items.length; i++) {
          if (items[i]?.letterCode !== 65 + i) {
            allValid = false;
            break;
          }
        }
        if (!allValid) break;
        const first = items[0];
        const title =
          first?.explicitGroupTitle ??
          (first ? findGroupHeaderTitle(lines, first.lineIndex, groupKey) : null) ??
          (byGroup.size > 1 ? groupKey : null);
        groups.push({
          id: groupKey,
          title,
          selectionMode: "single",
          options: items.map((item) => toChoiceOption(item, groupKey)),
        });
        totalOptions += items.length;
      }

      const endLine = run[run.length - 1]?.lineIndex ?? -1;
      if (
        allValid &&
        groups.length > 0 &&
        totalOptions <= MAX_TOTAL_GROUPED_OPTIONS &&
        endLine > bestEndLine
      ) {
        bestEndLine = endLine;
        bestSet = { kind: "grouped", groups };
        break;
      }
    }
  }

  return bestSet;
}

function compatibleStructure(a: ParsedCandidate, b: ParsedCandidate): boolean {
  if (a.format === "table" || b.format === "table") return a.format === b.format;
  if (a.format === "heading" || b.format === "heading") {
    return a.format === "heading" && b.format === "heading" && a.headingLevel === b.headingLevel;
  }
  return Math.abs(a.indent - b.indent) <= 1;
}

function extractSequentialRuns(
  lines: ReadonlyArray<SourceLine>,
  candidates: ReadonlyArray<ParsedCandidate>,
  startValue: number,
  maxLength: number,
  getValue: (item: ParsedCandidate) => number | null,
): ParsedCandidate[][] {
  const runs: ParsedCandidate[][] = [];
  const active: ParsedCandidate[][] = [];

  for (const item of candidates) {
    const value = getValue(item);
    if (value === null) continue;
    let appended = false;
    for (let i = active.length - 1; i >= 0; i--) {
      const run = active[i];
      const prev = run?.[run.length - 1];
      if (!run || !prev) continue;
      const prevValue = getValue(prev);
      if (prevValue === null || value !== prevValue + 1) continue;
      if (!compatibleStructure(prev, item)) continue;
      const maxGap =
        item.format === "heading" ||
        item.kind === "explicit-letter" ||
        item.kind === "explicit-number"
          ? MAX_HEADING_LINE_GAP
          : MAX_LIST_LINE_GAP;
      if (item.lineIndex - prev.lineIndex > maxGap) continue;
      if (
        item.format !== "table" &&
        hasAnyHeadingBetween(lines, prev.lineIndex, item.lineIndex, item.headingLevel)
      ) {
        continue;
      }
      if (run.length < maxLength) {
        run.push(item);
        appended = true;
        break;
      }
    }
    if (!appended && value === startValue) {
      active.push([item]);
    }
  }

  for (const run of active) {
    if (run.length >= 2) runs.push(run);
  }
  runs.sort((a, b) => (a[a.length - 1]?.lineIndex ?? 0) - (b[b.length - 1]?.lineIndex ?? 0));
  return runs;
}

function singleGroupSet(items: ReadonlyArray<ParsedCandidate>): AssistantChoiceSet {
  return {
    kind: "options",
    groups: [
      {
        id: "default",
        title: null,
        selectionMode: "multiple",
        options: items.map((item) => toChoiceOption(item, "default")),
      },
    ],
  };
}

function detectExplicitChoices(
  lines: ReadonlyArray<SourceLine>,
  lineCandidates: ReadonlyArray<ParsedCandidate>,
  tables: ReadonlyArray<ParsedTableBlock>,
): AssistantChoiceSet | null {
  const letterItems = lineCandidates.filter((item) => item.kind === "explicit-letter");
  const numberItems = lineCandidates.filter((item) => item.kind === "explicit-number");

  const tableExplicitLetters = tables
    .filter((t) => t.candidates.every((c) => c.kind === "explicit-letter"))
    .flatMap((t) =>
      extractSequentialRuns(lines, t.candidates, 65, MAX_LETTER_OPTIONS, (c) => c.letterCode),
    );
  const tableExplicitNumbers = tables
    .filter((t) => t.candidates.every((c) => c.kind === "explicit-number"))
    .flatMap((t) =>
      extractSequentialRuns(
        lines,
        t.candidates,
        1,
        MAX_EXPLICIT_NUMBER_OPTIONS,
        (c) => c.numericValue,
      ),
    );

  const runs = [
    ...extractSequentialRuns(lines, letterItems, 65, MAX_LETTER_OPTIONS, (c) => c.letterCode),
    ...extractSequentialRuns(
      lines,
      numberItems,
      1,
      MAX_EXPLICIT_NUMBER_OPTIONS,
      (c) => c.numericValue,
    ),
    ...tableExplicitLetters,
    ...tableExplicitNumbers,
  ].sort((a, b) => (a[a.length - 1]?.lineIndex ?? 0) - (b[b.length - 1]?.lineIndex ?? 0));

  const lastRun = runs[runs.length - 1];
  return lastRun ? singleGroupSet(lastRun) : null;
}

function detectLetterChoices(
  lines: ReadonlyArray<SourceLine>,
  lineCandidates: ReadonlyArray<ParsedCandidate>,
  tables: ReadonlyArray<ParsedTableBlock>,
): AssistantChoiceSet | null {
  const letterItems = lineCandidates.filter((item) => item.kind === "letter");
  const tableLetters = tables
    .filter((t) => t.candidates.every((c) => c.kind === "letter"))
    .flatMap((t) =>
      extractSequentialRuns(lines, t.candidates, 65, MAX_LETTER_OPTIONS, (c) => c.letterCode),
    );

  const runs = [
    ...extractSequentialRuns(lines, letterItems, 65, MAX_LETTER_OPTIONS, (c) => c.letterCode),
    ...tableLetters,
  ].sort((a, b) => (a[a.length - 1]?.lineIndex ?? 0) - (b[b.length - 1]?.lineIndex ?? 0));

  for (let i = runs.length - 1; i >= 0; i--) {
    const run = runs[i];
    if (!run) continue;
    const firstLine = run[0]?.lineIndex ?? 0;
    const lastLine = run[run.length - 1]?.lineIndex ?? 0;
    const hasCue = hasIntroChoiceCue(lines, firstLine) || hasTrailingChoiceCue(lines, lastLine);
    if (hasIntroReportCue(lines, firstLine) && !hasCue) continue;
    if (run.every((item) => item.shortTitle.length === 0)) continue;
    return singleGroupSet(run);
  }
  return null;
}

function collectZeroIndexedPrefixes(lines: ReadonlyArray<SourceLine>): Set<string> {
  const result = new Set<string>();
  for (const line of lines) {
    if (line.inCode) continue;
    const match = ZERO_INDEX_ALPHA_RE.exec(line.raw.trim());
    if (match?.[1]) result.add(match[1]);
  }
  return result;
}

function detectAlphaNumChoices(
  lines: ReadonlyArray<SourceLine>,
  lineCandidates: ReadonlyArray<ParsedCandidate>,
  tables: ReadonlyArray<ParsedTableBlock>,
): AssistantChoiceSet | null {
  const zeroPrefixes = collectZeroIndexedPrefixes(lines);
  const eligibleLineItems = lineCandidates.filter(
    (item) =>
      item.kind === "alpha-num" &&
      item.format !== "plain" &&
      item.prefix !== null &&
      !zeroPrefixes.has(item.prefix),
  );
  const sources: Array<ReadonlyArray<ParsedCandidate>> = [];
  if (eligibleLineItems.length >= 2) sources.push(eligibleLineItems);
  for (const table of tables) {
    if (
      table.candidates.every(
        (item) =>
          item.kind === "alpha-num" && item.prefix !== null && !zeroPrefixes.has(item.prefix),
      )
    ) {
      sources.push(table.candidates);
    }
  }

  let bestRun: ParsedCandidate[] | null = null;
  let bestEnd = -1;

  for (const source of sources) {
    const runs: ParsedCandidate[][] = [];
    let current: ParsedCandidate[] = [];
    let seen = new Set<string>();
    for (const item of source) {
      const prev = current[current.length - 1];
      const tooFar = prev !== undefined && item.lineIndex - prev.lineIndex > MAX_ALPHA_NUM_LINE_GAP;
      if (seen.has(item.label) || tooFar || current.length >= MAX_ALPHA_NUM_OPTIONS) {
        if (current.length >= 2) runs.push(current);
        current = [];
        seen = new Set<string>();
      }
      current.push(item);
      seen.add(item.label);
    }
    if (current.length >= 2) runs.push(current);

    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i];
      if (!run || run.length < 2) continue;
      const firstLine = run[0]?.lineIndex ?? 0;
      const lastLine = run[run.length - 1]?.lineIndex ?? 0;
      const introCue = hasIntroChoiceCue(lines, firstLine);
      const trailingCue = hasTrailingChoiceCue(lines, lastLine);
      const hasCue = introCue || trailingCue;
      if (hasIntroReportCue(lines, firstLine) && !trailingCue) continue;

      const byPrefix = new Map<string, ParsedCandidate[]>();
      for (const item of run) {
        const key = item.prefix ?? "";
        const list = byPrefix.get(key) ?? [];
        list.push(item);
        byPrefix.set(key, list);
      }

      const hasTechnicalPrefix = [...byPrefix.keys()].some((prefix) =>
        TECHNICAL_ALPHA_PREFIXES.has(prefix),
      );
      const everyPrefixSequential = [...byPrefix.values()].every((items) => {
        if (items.length < 2) return false;
        return items.every((item, idx) => item.numericValue === idx + 1);
      });

      const valid = hasCue ? true : !hasTechnicalPrefix && everyPrefixSequential;
      if (valid && lastLine > bestEnd) {
        bestEnd = lastLine;
        bestRun = run;
        break;
      }
    }
  }

  return bestRun ? singleGroupSet(bestRun) : null;
}

function detectNumberChoices(
  lines: ReadonlyArray<SourceLine>,
  lineCandidates: ReadonlyArray<ParsedCandidate>,
  tables: ReadonlyArray<ParsedTableBlock>,
): AssistantChoiceSet | null {
  const numberItems = lineCandidates.filter((item) => item.kind === "number");
  const lineRuns = extractSequentialRuns(
    lines,
    numberItems,
    1,
    MAX_NUMBER_OPTIONS,
    (c) => c.numericValue,
  );

  const tableRuns: Array<{ readonly run: ParsedCandidate[]; readonly explicitHeader: boolean }> =
    [];
  for (const table of tables) {
    if (!table.candidates.every((c) => c.kind === "number")) continue;
    const isChoiceHeader = TABLE_CHOICE_HEADER_RE.test(table.headerFirstCell);
    const isGenericHeader = TABLE_GENERIC_NUM_HEADER_RE.test(table.headerFirstCell);
    if (!isChoiceHeader && !isGenericHeader) continue;
    for (const run of extractSequentialRuns(
      lines,
      table.candidates,
      1,
      MAX_NUMBER_OPTIONS,
      (c) => c.numericValue,
    )) {
      tableRuns.push({ run, explicitHeader: isChoiceHeader });
    }
  }

  const allRuns = [...lineRuns.map((run) => ({ run, explicitHeader: false })), ...tableRuns].sort(
    (a, b) => (a.run[a.run.length - 1]?.lineIndex ?? 0) - (b.run[b.run.length - 1]?.lineIndex ?? 0),
  );

  for (let i = allRuns.length - 1; i >= 0; i--) {
    const entry = allRuns[i];
    if (!entry) continue;
    const { run, explicitHeader } = entry;
    const firstLine = run[0]?.lineIndex ?? 0;
    const lastLine = run[run.length - 1]?.lineIndex ?? 0;
    if (run.some((item) => item.shortTitle.length === 0)) continue;

    const introCue = hasIntroChoiceCue(lines, firstLine);
    const introReport = hasIntroReportCue(lines, firstLine);
    const trailingCue = hasTrailingChoiceCue(lines, lastLine);
    const trailingLines = collectNonEmptyAfter(lines, lastLine).length;

    if (introReport && !trailingCue) continue;
    if (!explicitHeader && !trailingCue && !(introCue && trailingLines <= 6)) continue;
    return singleGroupSet(run);
  }

  return null;
}

function detectYesNoQuestion(
  lines: ReadonlyArray<SourceLine>,
  yesLabel: string,
  noLabel: string,
): AssistantChoiceSet | null {
  let endIndex = lines.length - 1;
  while (endIndex >= 0) {
    const line = lines[endIndex];
    if (!line) {
      endIndex -= 1;
      continue;
    }
    if (line.inCode) return null;
    const trimmed = line.raw.trim();
    if (!trimmed || HORIZONTAL_RULE_RE.test(trimmed)) {
      endIndex -= 1;
      continue;
    }
    break;
  }
  if (endIndex < 0) return null;

  const listLineRe = /^(?:[-*+\u2022]|\d+[.)])\s+/;
  const endsWithListItem = listLineRe.test((lines[endIndex]?.raw ?? "").trim());
  const paragraphLines: string[] = [];
  let bulletCount = 0;
  for (let i = endIndex; i >= 0; i--) {
    const line = lines[i];
    if (!line || line.inCode) break;
    const trimmed = line.raw.trim();
    if (!trimmed || HORIZONTAL_RULE_RE.test(trimmed)) break;
    const isList = listLineRe.test(trimmed);
    if (!endsWithListItem && (isList || trimmed.startsWith("#") || trimmed.startsWith("|"))) {
      break;
    }
    if (isList) bulletCount += 1;
    paragraphLines.unshift(trimmed);
  }

  if (bulletCount >= 2) return null;
  const paragraphText = stripInlineMarkdown(paragraphLines.join(" "))
    .replace(/["'\u201d\u2019)\]]+$/, "")
    .trim();
  if (!paragraphText.endsWith("?")) return null;

  const questionMarkCount = (paragraphText.match(/\?/g) ?? []).length;
  if (questionMarkCount > 1) return null;

  const splitIndex = Math.max(
    paragraphText.lastIndexOf(". "),
    paragraphText.lastIndexOf("! "),
    paragraphText.lastIndexOf("; "),
  );
  const lastSentence = (
    splitIndex >= 0 ? paragraphText.slice(splitIndex + 2) : paragraphText
  ).trim();
  if (lastSentence.length < 4 || lastSentence.length > 220) return null;

  let normalized = normalizeForMatch(lastSentence).replace(/^["'\u201c\u2018([\s]+/, "");
  for (let pass = 0; pass < 2; pass++) {
    const stripped = normalized.replace(YES_NO_PREFIX_STRIP_RE, "");
    if (stripped === normalized) break;
    normalized = stripped;
  }

  if (OPEN_QUESTION_RE.test(normalized) || OPEN_EMBEDDED_RE.test(normalized)) return null;
  if (INFO_REQUEST_RE.test(normalized)) return null;
  if (/\s+(?:ou|or)\s+/.test(normalized) && !POLAR_OR_SUFFIX_RE.test(normalized)) return null;

  const isYesNo =
    YES_NO_PT_START_RE.test(normalized) ||
    YES_NO_PT_SUFFIX_RE.test(normalized) ||
    YES_NO_EN_START_RE.test(normalized) ||
    YES_NO_EN_SUFFIX_RE.test(normalized);

  if (!isYesNo) return null;

  return {
    kind: "yes-no",
    groups: [
      {
        id: "yes-no",
        title: null,
        selectionMode: "single",
        options: [
          {
            id: "yes-no:yes",
            label: yesLabel,
            shortTitle: "",
            fullTitle: yesLabel,
            truncated: false,
            groupId: "yes-no",
          },
          {
            id: "yes-no:no",
            label: noLabel,
            shortTitle: "",
            fullTitle: noLabel,
            truncated: false,
            groupId: "yes-no",
          },
        ],
      },
    ],
  };
}

export function detectAssistantChoices(
  rawText: string,
  labels: { readonly yes: string; readonly no: string },
): AssistantChoiceSet | null {
  if (!rawText || rawText.trim().length < 4) return null;
  const lines = stripCodeFences(rawText);
  const lineCandidates: ParsedCandidate[] = [];
  const inlineCandidates: ParsedCandidate[] = [];

  for (const line of lines) {
    const inline = parseInlineQuestionGroupLine(line);
    if (inline.length >= 2) {
      inlineCandidates.push(...inline);
      continue;
    }
    const parsed = parseLabeledLine(line);
    if (parsed) lineCandidates.push(parsed);
  }

  const tables = parseMarkdownTables(lines);

  return (
    buildQuestionLetterSet(lines, lineCandidates, inlineCandidates, tables) ??
    detectExplicitChoices(lines, lineCandidates, tables) ??
    detectLetterChoices(lines, lineCandidates, tables) ??
    detectAlphaNumChoices(lines, lineCandidates, tables) ??
    detectNumberChoices(lines, lineCandidates, tables) ??
    detectYesNoQuestion(lines, labels.yes, labels.no)
  );
}

export function findLatestAssistantChoiceMessage(
  timelineEntries: ReadonlyArray<TimelineEntry>,
): LatestAssistantChoiceMessage | null {
  for (let i = timelineEntries.length - 1; i >= 0; i--) {
    const entry = timelineEntries[i];
    if (!entry) continue;
    if (entry.kind === "proposed-plan") return null;
    if (entry.kind === "sent-message") {
      if (entry.text.trim().length > 0) {
        return { id: entry.id, text: entry.text };
      }
      continue;
    }
    if (entry.kind === "message") {
      if (entry.message.role === "user") return null;
      if (entry.message.role !== "assistant") continue;
      if (entry.message.streaming) return null;
      const status = entry.projectedItem?.item.status;
      if (status === "interrupted" || status === "failed") return null;
      if (entry.message.text.trim().length > 0) {
        return { id: entry.message.id, text: entry.message.text };
      }
    }
  }
  return null;
}

function orderSelectedIds(choiceSet: AssistantChoiceSet, selected: ReadonlySet<string>): string[] {
  const ordered: string[] = [];
  for (const group of choiceSet.groups) {
    for (const option of group.options) {
      if (selected.has(option.id)) ordered.push(option.id);
    }
  }
  return ordered;
}

export function toggleChoiceSelection(
  choiceSet: AssistantChoiceSet,
  selectedIds: ReadonlyArray<string>,
  optionId: string,
): string[] {
  const targetGroup = choiceSet.groups.find((group) =>
    group.options.some((option) => option.id === optionId),
  );
  if (!targetGroup) return [...selectedIds];
  const next = new Set(selectedIds);
  if (next.has(optionId)) {
    next.delete(optionId);
  } else {
    if (targetGroup.selectionMode === "single") {
      for (const option of targetGroup.options) next.delete(option.id);
    }
    next.add(optionId);
  }
  return orderSelectedIds(choiceSet, next);
}

export function ensureChoiceSelected(
  choiceSet: AssistantChoiceSet,
  selectedIds: ReadonlyArray<string>,
  optionId: string,
): string[] {
  const targetGroup = choiceSet.groups.find((group) =>
    group.options.some((option) => option.id === optionId),
  );
  if (!targetGroup) return [...selectedIds];
  const next = new Set(selectedIds);
  if (!next.has(optionId)) {
    if (targetGroup.selectionMode === "single") {
      for (const option of targetGroup.options) next.delete(option.id);
    }
    next.add(optionId);
  }
  return orderSelectedIds(choiceSet, next);
}

export function formatChoiceDraftPrefix(
  choiceSet: AssistantChoiceSet,
  selectedIds: ReadonlyArray<string>,
  prefixLabel: string,
): string {
  if (selectedIds.length === 0) return "";
  const selectedSet = new Set(selectedIds);
  const selectedLabels: string[] = [];
  for (const group of choiceSet.groups) {
    for (const option of group.options) {
      if (selectedSet.has(option.id)) selectedLabels.push(option.label);
    }
  }
  if (selectedLabels.length === 0) return "";
  if (choiceSet.kind === "yes-no") return selectedLabels[0] ?? "";
  if (choiceSet.kind === "grouped") return selectedLabels.join(" \u00b7 ");
  return `${prefixLabel}: ${selectedLabels.join(", ")}`;
}

export function mergeChoiceDraft(
  currentPrompt: string,
  previousPrefix: string,
  nextPrefix: string,
): string {
  if (previousPrefix.length > 0 && currentPrompt.startsWith(previousPrefix)) {
    const suffix = currentPrompt.slice(previousPrefix.length);
    if (nextPrefix.length === 0) {
      return suffix.replace(/^[ \t]+|^\r?\n/, "");
    }
    return suffix.length === 0 ? nextPrefix : `${nextPrefix}${suffix}`;
  }
  if (nextPrefix.length === 0) return currentPrompt;
  if (currentPrompt.trim().length === 0) return nextPrefix;
  return `${nextPrefix}\n${currentPrompt}`;
}
