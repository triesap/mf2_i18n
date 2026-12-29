<script lang="ts">
  import { documentAttributes, type Locale } from "@fixture/catalog/locales";
  import { loadLiterals } from "@fixture/catalog/literals";
  import { onMount } from "svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  let liveLabel = $state<string>();
  let hydrated = $state(false);
  onMount(() => { hydrated = true; });

  async function switchLanguage(locale: Locale) {
    const label = await loadLiterals(locale, "demo");
    Object.assign(document.documentElement, documentAttributes(locale));
    liveLabel = label("demo.nested.label");
  }
</script>

<h1>{liveLabel ?? data.label}</h1>
<button type="button" disabled={!hydrated} onclick={() => switchLanguage("fr")}>French in place</button>
<form method="POST">
  <label>Language
    <select name="locale">
      {#each data.choices as choice}
        <option value={choice.value} selected={choice.value === data.locale}>{choice.name}</option>
      {/each}
    </select>
  </label>
  <button>Apply</button>
</form>
