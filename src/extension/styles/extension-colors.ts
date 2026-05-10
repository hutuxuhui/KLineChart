/**
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { ExtensionStyles } from '../../common/Styles'

/**
 * Built-in extension color values for each theme.
 * These are the single source of truth — referenced by both the style presets
 * (dark.ts / light.ts) and exported for static access outside the chart.
 */
export const BUILT_IN_EXTENSION_MAP: Record<string, ExtensionStyles> = {
  dark: {
    backgroundColor: '#16213e',
    timeShareLineColor: '#FFFFFF',
    separatorColor: '#333333'
  },
  light: {
    backgroundColor: '#ffffff',
    timeShareLineColor: '#4A90D9',
    separatorColor: '#DDDDDD'
  }
}
