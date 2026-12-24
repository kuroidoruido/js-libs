import { isNotDefined } from "@anthonypena/fp/predicates";
import { css, Webco, WithShadow } from "./utils/webco";
import { ICON_SVG } from "./utils/iconSvg";

const style = css`
    button {
        position: absolute;
        top: 1rem;
        right: 1rem;
    }
`;

@Webco("ninja-devtool")
export class NinjaDevtool extends WithShadow {
    constructor() {
        super("closed");
    }

    render() {
        const container = document.createElement("div");
        container.innerHTML = `
        <button>${ICON_SVG}</button>

        <style>${style}</style>
        `;
        return container;
    }
}
