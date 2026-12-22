<!-- Numbered steps. Every ### heading inside starts one. -->
<template>
  <div class="steps"><slot /></div>
</template>

<style>
.steps {
  margin-top: 28px;
  padding-left: 44px;
  counter-reset: step;
}

.prose .steps > h3 {
  position: relative;
  margin-top: 40px;
  padding-top: 1px;
  counter-increment: step;
}

.steps > h3::before {
  position: absolute;
  top: -1px;
  left: -44px;
  color: var(--ember);
  font-size: 21px;
  font-stretch: 116%;
  font-weight: 700;
  content: counter(step);
}

.prose .steps > h3 .header-anchor {
  display: none;
}

@media (max-width: 560px) {
  .steps {
    padding-left: 30px;
  }

  .steps > h3::before {
    left: -30px;
  }
}
</style>
