import {safePlatformJson} from './extension-platform.ts';

export type ToolSchema={
 type:'object'|'array'|'string'|'integer'|'boolean';
 properties?:Record<string,ToolSchema>;required?:string[];additionalProperties?:boolean;
 items?:ToolSchema;enum?:string[];minimum?:number;minItems?:number;maxItems?:number;
 minLength?:number;maxLength?:number;description?:string;
};

/** Package declarations and model calls share the same supported JSON Schema vocabulary. */
export function parseToolSchema(input:unknown):ToolSchema{
 const value=safePlatformJson(input);
 const fields=new Set(['type','properties','required','additionalProperties','items','enum','minimum','minItems','maxItems','minLength','maxLength','description']);
 function check(value:unknown):void{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid extension tool schema');
  const schema=value as Record<string,unknown>;
  if(Object.keys(schema).some(key=>!fields.has(key))||!['object','array','string','integer','boolean'].includes(String(schema.type)))throw Error('Unsupported extension tool schema');
  if(schema.properties!==undefined){if(!schema.properties||typeof schema.properties!=='object'||Array.isArray(schema.properties))throw Error('Invalid tool properties');for(const child of Object.values(schema.properties))check(child);}
  if(schema.items!==undefined)check(schema.items);
  if(schema.required!==undefined&&(!Array.isArray(schema.required)||schema.required.some(key=>typeof key!=='string'||!schema.properties||!Object.prototype.hasOwnProperty.call(schema.properties,key))))throw Error('Invalid required tool fields');
  if(schema.enum!==undefined&&(!Array.isArray(schema.enum)||schema.enum.some(value=>typeof value!=='string')))throw Error('Invalid tool enum');
  if(schema.additionalProperties!==undefined&&typeof schema.additionalProperties!=='boolean')throw Error('Invalid additional tool fields');
  if(schema.description!==undefined&&typeof schema.description!=='string')throw Error('Invalid tool description');
  for(const key of ['minimum','minItems','maxItems','minLength','maxLength'])if(schema[key]!==undefined&&(typeof schema[key]!=='number'||!Number.isSafeInteger(schema[key])))throw Error('Invalid tool schema limit');
 }
 check(value);if((value as ToolSchema).type!=='object')throw Error('Tool arguments must be an object');return value as ToolSchema;
}

export function validateToolInput(schema:ToolSchema,args:unknown):string[]{
  const issues: string[] = [];
  function validate(schema: ToolSchema, value: unknown, path: string) {
    if (schema.type === 'object') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        issues.push(`${path} must be an object`);
        return;
      }
      const object = value as Record<string, unknown>;
      for (const key of schema.required ?? [])
        if (!Object.prototype.hasOwnProperty.call(object, key)) issues.push(`${path}.${key} is required`);
      for (const [key, entry] of Object.entries(object)) {
        const field = schema.properties?.[key];
        if (field) validate(field, entry, `${path}.${key}`);
        else if (schema.additionalProperties === false) issues.push(`${path}.${key} is not allowed`);
      }
    } else if (schema.type === 'array') {
      if (!Array.isArray(value)) {
        issues.push(`${path} must be an array`);
        return;
      }
      if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? 1000))
        issues.push(`${path} has an invalid item count`);
      if (schema.items) value.forEach((entry, index) => validate(schema.items!, entry, `${path}[${index}]`));
    } else if (schema.type === 'string') {
      if (
        typeof value !== 'string' ||
        value.trim().length < (schema.minLength ?? 0) ||
        value.length > (schema.maxLength ?? 2_000_000)
      )
        issues.push(`${path} must be a nonempty string within the declared length`);
      else if (schema.enum && !schema.enum.includes(value))
        issues.push(`${path} must be one of ${schema.enum.join(', ')}`);
    } else if (schema.type === 'integer') {
      if (!Number.isSafeInteger(value) || Number(value) < (schema.minimum ?? Number.MIN_SAFE_INTEGER))
        issues.push(`${path} must be an integer >= ${schema.minimum ?? Number.MIN_SAFE_INTEGER}`);
    } else if (typeof value !== 'boolean') issues.push(`${path} must be a boolean`);
  }
  validate(schema,args,'arguments');return issues.slice(0,20);
}
