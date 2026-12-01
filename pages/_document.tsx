import Document, {
  Html, Head, Main, NextScript, type DocumentContext, type DocumentInitialProps,
} from 'next/document';

type Props = DocumentInitialProps & { nonce?: string };

export default class AppDocument extends Document<Props> {
  static async getInitialProps(ctx: DocumentContext): Promise<Props> {
    const initialProps = await Document.getInitialProps(ctx);
    const value = ctx.req?.headers['x-nonce'];
    return { ...initialProps, nonce: Array.isArray(value) ? value[0] : value };
  }

  render() {
    const { nonce } = this.props;
    return (
      <Html lang="en">
        <Head nonce={nonce} />
        <body className="antialiased">
          <Main />
          <NextScript nonce={nonce} />
        </body>
      </Html>
    );
  }
}
