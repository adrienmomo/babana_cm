/** @odoo-module **/

import publicWidget from "@web/legacy/js/public/public_widget";

function normalize(text) {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

publicWidget.registry.BabanaFaq = publicWidget.Widget.extend({
    selector: "[data-babana-faq]",
    events: {
        "input .bb-faq-input": "onSearch",
        "click [data-filter]": "onFilter",
    },

    start() {
        this.category = "all";
        this.search = this.el.querySelector(".bb-faq-input");
        this.empty = this.el.querySelector(".bb-empty");
        this.groups = [...this.el.querySelectorAll(".bb-faq-category")].map((element) => ({
            element,
            questions: [...element.querySelectorAll("[data-category]")].map((question) => ({
                element: question,
                category: question.dataset.category,
                text: normalize([element.querySelector("h2")?.textContent, ...Array.from(
                    question.querySelectorAll("summary, .bb-answer"), (part) => part.textContent,
                )].join(" ")),
            })),
        }));
        this.updateResults();
        return this._super(...arguments);
    },

    onSearch() {
        this.updateResults();
    },

    onFilter(event) {
        this.category = event.currentTarget.dataset.filter;
        for (const button of this.el.querySelectorAll("[data-filter]")) {
            button.setAttribute("aria-pressed", String(button.dataset.filter === this.category));
        }
        this.updateResults();
    },

    updateResults() {
        const words = normalize(this.search.value).split(/\s+/).filter(Boolean);
        let found = false;
        for (const group of this.groups) {
            let groupVisible = false;
            for (const question of group.questions) {
                const inCategory = this.category === "all" || question.category === this.category;
                const visible = inCategory && words.every((word) => question.text.includes(word));
                question.element.hidden = !visible;
                groupVisible ||= visible;
            }
            group.element.hidden = !groupVisible;
            found ||= groupVisible;
        }
        this.empty.hidden = found;
    },

    destroy() {
        for (const group of this.groups) {
            group.element.hidden = false;
            for (const question of group.questions) {
                question.element.hidden = false;
            }
        }
        this.empty.hidden = true;
        this.search.value = "";
        for (const button of this.el.querySelectorAll("[data-filter]")) {
            button.setAttribute("aria-pressed", String(button.dataset.filter === "all"));
        }
        return this._super(...arguments);
    },
});
