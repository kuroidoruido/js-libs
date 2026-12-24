import { isNotDefined } from "@anthonypena/fp";

export function Webco(tagName: string) {
    return function (target: CustomElementConstructor) {
        if (isNotDefined(customElements.get(tagName))) {
            customElements.define(tagName, target);
        }
    };
}

export abstract class WithShadow extends HTMLElement {
    #shadowDom: ShadowRoot;

    constructor(shadowRootMode: ShadowRootInit["mode"] = "open") {
        super();
        this.#shadowDom = this.attachShadow({ mode: shadowRootMode });
        this.refresh();
    }

    refresh() {
        const content = this.render();
        if (typeof content === "string") {
            this.#shadowDom.innerHTML = content;
        } else {
            this.#shadowDom.appendChild(content);
        }
    }

    abstract render(): HTMLElement | string;
}

export const css = String.raw;
