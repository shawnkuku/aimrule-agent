import { setReact, setReactDOM } from '../src/react.js'
import AimRulePage, {
  AimRuleTabBody,
  AIMRULE_TAB_ID,
  AIMRULE_TAB_KIND,
  aimruleTabDefinition,
  createPlugin,
  insertIntoMainComposer,
  openFilesInSidebar,
  openSourceInSidebar,
} from '../src/app.jsx'

/** Bind the browser React instance and return the page component. */
export function mount(React) {
  setReact(React)
  return AimRulePage
}

/** Bind React and ReactDOM, then return the tab body and contract helpers. */
export function mountTab(React, ReactDOM) {
  setReact(React)
  setReactDOM(ReactDOM)
  return {
    AimRuleTabBody,
    AIMRULE_TAB_ID,
    AIMRULE_TAB_KIND,
    aimruleTabDefinition,
    createPlugin,
    insertIntoMainComposer,
    openFilesInSidebar,
    openSourceInSidebar,
  }
}
