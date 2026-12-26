# frozen_string_literal: true

source "https://rubygems.org"

# These are copies of the theme's files: re-sync them when bumping this.
#   _layouts/post.html
#   _includes/{sidebar,topbar,post-paginator}.html
#   assets/js/data/swconf.js
#   assets/img/favicons/site.webmanifest
gem "jekyll-theme-chirpy", "~> 7.6.0"

gem "html-proofer", "~> 5.0", group: :test

platforms :windows, :jruby do
  gem "tzinfo", ">= 1", "< 3"
  gem "tzinfo-data"
end

gem "wdm", "~> 0.2.0", :platforms => [:windows]
