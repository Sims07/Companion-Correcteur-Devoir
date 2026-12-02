# Visual regression and browser validation

The browser suite protects the main teacher journeys and the visual contracts shared by Correction, model evaluation and Observability.

## What is checked

Run the full browser suite with:

```bash
npm run test:e2e
```

The `visual regression contracts` suite runs the three main workspaces at desktop (1440 px) and mobile (390 px) widths. It checks:

- primary landmarks and workspace surfaces remain visible;
- shared panel background, border and radius stay aligned with design-system tokens;
- no horizontal document overflow is introduced at the tested widths;
- reduced-motion preferences remove non-essential card transitions.

The tests also capture full-page PNG evidence for the assignment library, copy workspace, model evaluation and Observability. CI publishes these files as the `visual-regression-evidence` artifact, including when another test fails.

## Light palette regression

`application-theme.spec.ts` navigue de la bibliothèque aux réglages IA, à la correction, au Laboratoire, aux paramètres généraux et au suivi. Le parcours vérifie les couleurs calculées de la navigation, des surfaces, des champs et des switches avec les préférences système claire et sombre, sur des largeurs ordinateur et mobile. Il produit les mêmes captures pour les deux préférences sur Chromium et WebKit.

```bash
npx playwright install --with-deps chromium webkit
npm run test:e2e -- application-theme.spec.ts
```

WebKit couvre le rendu du navigateur. La validation d’une PWA installée sur un appareil reste un contrôle distinct.

## Reviewing visual evidence

1. Open the successful or failed **Tests** workflow run in GitHub Actions.
2. Download the `visual-regression-evidence` artifact.
3. Compare the desktop and mobile captures when reviewing a UI pull request.

The captures are review evidence, not committed pixel-golden files: the suite deliberately asserts stable layout and semantic style contracts instead of brittle pixel equality across operating-system font rasterizers. Storybook remains the component-level visual reference and is built in the same CI workflow.

## Adding coverage

When a new major workspace or responsive layout is introduced, add a browser scenario that checks its semantic landmarks, token-derived styles and horizontal overflow at representative viewport widths. Capture a full-page image so reviewers can inspect the rendered result. Keep workflow data deterministic and do not include real student copies or personal information in screenshots.
