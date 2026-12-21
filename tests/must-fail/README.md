# Must-fail scenarios

Each scenario here asserts something that is not true on the site
`scripts/install-site-template.sh` builds, and must fail at its last step with
the message its description announces (`Fails with: ...`), the page and a
hint, and no Playwright call log or stack. `npm run test:must-fail` runs them
(`tests/check-must-fail.js`); CI runs it in every lane. They are not part of
`npm test` and create nothing on the site.
