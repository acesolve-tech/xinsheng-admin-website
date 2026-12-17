/** All Mandarin dictionaries, one file per app area (duplicates across files must agree). */
import bank from "./bank"
import core from "./core"
import finance from "./finance"
import production from "./production"
import warehouse from "./warehouse"

const zh: Record<string, string> = { ...core, ...finance, ...bank, ...warehouse, ...production }

export default zh
