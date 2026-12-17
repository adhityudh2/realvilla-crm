/*
 * Adapted from Twenty (https://github.com/twentyhq/twenty),
 * packages/twenty-shared/src/types/FieldMetadataType.ts, licensed AGPL-3.0.
 * Trimmed to the field types the REALVILLA CRM supports and extended with MONEY,
 * MULTI_SELECT backed by admin lists, FILE and LINK.
 */
export enum FieldMetadataType {
  TEXT = 'TEXT',
  RICH_TEXT = 'RICH_TEXT',
  NUMBER = 'NUMBER',
  MONEY = 'MONEY',
  DATE = 'DATE',
  DATE_TIME = 'DATE_TIME',
  BOOLEAN = 'BOOLEAN',
  SELECT = 'SELECT',
  MULTI_SELECT = 'MULTI_SELECT',
  EMAIL = 'EMAIL',
  PHONE = 'PHONE',
  LINK = 'LINK',
  FILE = 'FILE',
  RELATION = 'RELATION',
  RATING = 'RATING',
}

/** Types an admin may pick when creating a custom field. */
export const CUSTOM_FIELD_TYPES: FieldMetadataType[] = [
  FieldMetadataType.TEXT,
  FieldMetadataType.RICH_TEXT,
  FieldMetadataType.NUMBER,
  FieldMetadataType.MONEY,
  FieldMetadataType.DATE,
  FieldMetadataType.BOOLEAN,
  FieldMetadataType.SELECT,
  FieldMetadataType.MULTI_SELECT,
  FieldMetadataType.LINK,
  FieldMetadataType.FILE,
];
