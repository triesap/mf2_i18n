<script>
  let { data } = $props();
</script>

<p>{data.greeting}</p>
{#await data.streamed}
  <span>Loading</span>
{:then message}
  <span>{message}</span>
{/await}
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
