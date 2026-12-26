# frozen_string_literal: true

# Publishes the portfolio (the Vite app in portfolio/) as the root of the site.
#
# Jekyll only handles the blog. The portfolio's build output is added here as
# static files, so `jekyll serve`, the sitemap and the deploy see a single site.

module Portfolio
  DIST = File.join('portfolio', 'dist').freeze

  class Generator < Jekyll::Generator
    def generate(site)
      dist = File.join(site.source, DIST)
      return report_missing_build unless File.file?(File.join(dist, 'index.html'))

      Dir.glob('**/*', base: dist).each do |path|
        next unless File.file?(File.join(dist, path))

        site.static_files << Jekyll::StaticFile.new(
          site, dist, File.dirname("/#{path}"), File.basename(path)
        )
      end
    end

    private

    # A deploy without the build would publish a site with no home page.
    def report_missing_build
      message = "#{DIST} not found, so the site has no home page. Run tools/build-portfolio.sh."
      raise Jekyll::Errors::FatalException, message if Jekyll.env == 'production'

      Jekyll.logger.warn 'Portfolio:', message
    end
  end
end
