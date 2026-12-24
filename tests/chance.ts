/**
 * Our laws are tried on random cases, new ones in every run: that is how they find what nobody thought of. A run that
 * publishes must not depend on luck, so it takes FC_SEED, and with it always the same cases.
 */
import fc from "fast-check";

if (process.env.FC_SEED) fc.configureGlobal({ ...fc.readConfigureGlobal(), seed: Number(process.env.FC_SEED) });
