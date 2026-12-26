// The changes of the config files. Both pass the write gate, and the config writer does them.
import * as z from 'zod/mini';
import { isProjectId } from './dashboard-memories.js';
import { revertProject, saveSettings } from './dashboard-settings.js';
import { WriteRefused, type ConfigWrite } from './dashboard-write.js';

const id = z.optional(z.string().check(z.regex(/^[a-f0-9]{16}$/)));
const project = z.optional(z.string().check(z.refine(isProjectId)));
const token = z.string().check(z.maxLength(100));
const path = z.array(z.string()).check(z.minLength(1), z.maxLength(8));
const change = z.union([z.strictObject({ path, remove: z.literal(true) }), z.strictObject({ path, value: z.unknown() })]);

const saveBody = z.strictObject({
  scope: z.enum(['user', 'project']), id, project, token,
  changes: z.array(change).check(z.minLength(1), z.maxLength(100)),
});
const revertBody = z.strictObject({ id, project, token });

/** A project is named one way, and the user file needs no name. */
const named = (input: { id?: string; project?: string }): number => Number(input.id !== undefined) + Number(input.project !== undefined);

const save: ConfigWrite<z.infer<typeof saveBody>> = {
  body: saveBody,
  run: (input, context) => {
    if (named(input) !== (input.scope === 'user' ? 0 : 1)) throw new WriteRefused('invalid-request');
    return saveSettings(input, context);
  },
};

const revert: ConfigWrite<z.infer<typeof revertBody>> = {
  body: revertBody,
  run: (input, context) => {
    if (named(input) !== 1) throw new WriteRefused('invalid-request');
    return revertProject(input, context);
  },
};

export const settingsWrites = { 'config-save': save, 'config-revert': revert };
