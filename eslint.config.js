import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

export default tseslint.config(
    { ignores: ['**/node_modules/**', '**/dist/**', '**/target/**', 'packages/api-client/src/generated/**'] },
    {
        files: ['packages/ui/**/*.{ts,tsx}', 'apps/desktop/src/**/*.{ts,tsx}', 'apps/desktop/e2e/**/*.{ts,tsx}'],
        extends: [tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    }
)
