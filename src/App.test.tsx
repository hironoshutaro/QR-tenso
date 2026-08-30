import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';
import { ThemeProvider } from './ui';

afterEach(cleanup);

describe('QR Transfer app', () => {
  it('switches between text and file send/receive modes', () => {
    render(
      <ThemeProvider storageKey="qr-relay.test-theme">
        <App />
      </ThemeProvider>,
    );

    expect(screen.getByRole('heading', { name: 'QR Relay' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'QR Relay ホーム' })).toBeVisible();
    expect(screen.getByText('ローカル処理')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'テキストを入力' }),
    ).toBeVisible();

    const modeSelect = screen.getByRole('combobox', { name: 'やりたいこと' });

    fireEvent.change(modeSelect, { target: { value: 'text-receive' } });
    expect(
      screen.getByRole('heading', { name: 'QRコードを読み取る' }),
    ).toBeVisible();

    fireEvent.change(modeSelect, { target: { value: 'file-receive' } });
    expect(
      screen.getByRole('heading', { name: '分割QRを連続受信' }),
    ).toBeVisible();

    fireEvent.change(modeSelect, { target: { value: 'file-send' } });
    expect(
      screen.getByRole('heading', { name: 'ファイルをQRに分割' }),
    ).toBeVisible();
  });
});
