import * as Sentry from '@sentry/nextjs';
import Error from 'next/error';
import type { ErrorProps } from 'next/error';
import type { NextPage } from 'next';

const ErrorPage: NextPage<ErrorProps> = props => <Error statusCode={props.statusCode} />;

ErrorPage.getInitialProps = async context => {
  await Sentry.captureUnderscoreErrorException(context);
  return Error.getInitialProps(context);
};

export default ErrorPage;
